import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / ".github" / "workflows" / "release.yaml"
if not RELEASE.is_file():
    RELEASE = ROOT / ".github" / "workflows" / "release.yml"


def job_block(workflow: str, name: str) -> str:
    match = re.search(
        rf"(?ms)^  {re.escape(name)}:\s*\n(.*?)(?=^  [a-zA-Z0-9_-]+:\s*$|\Z)",
        workflow,
    )
    if not match:
        raise AssertionError(f"Missing release job: {name}")
    return match.group(1)


class CandidateFirstWorkflowTest(unittest.TestCase):
    def test_new_candidate_persists_the_version_with_its_rc_suffix(self) -> None:
        workflow = RELEASE.read_text(encoding="utf-8")
        candidate = job_block(workflow, "candidate")
        tag = candidate.index('tag="$tag-rc.$RC_NUMBER"')
        version = candidate.index('version="$(release_version_from_tag "$tag")"', tag)
        self.assertGreater(candidate.index('VERSION="$version" node -e', version), version)
        self.assertIn('"version": "$VERSION"', job_block(workflow, "prepare-draft"))

    def test_release_pipeline_orders_validation_publish_and_promotion(self) -> None:
        workflow = RELEASE.read_text(encoding="utf-8")
        names = ["candidate", "validate", "prepare-draft", "promote"]
        positions = [workflow.index(f"\n  {name}:") for name in names]
        self.assertEqual(positions, sorted(positions))
        self.assertRegex(job_block(workflow, "validate"), r"candidate_sha:")
        self.assertRegex(job_block(workflow, "prepare-draft"), r"needs:.*validate")
        self.assertIn("needs: candidate", job_block(workflow, "promote"))
        self.assertIn("if: inputs.release_action == 'publish-draft'", job_block(workflow, "promote"))
        self.assertIn("if: inputs.release_action != 'publish-draft'", job_block(workflow, "validate"))
        self.assertRegex(job_block(workflow, "candidate"), r"candidate_ref_present=")
        self.assertRegex(job_block(workflow, "prepare-draft"), r"assert_candidate_ref_state")
        self.assertRegex(job_block(workflow, "promote"), r"assert_candidate_ref_state")
        self.assertRegex(job_block(workflow, "promote"), r"promote_refs?")
        self.assertNotRegex(job_block(workflow, "prepare-draft"), r"promote_refs?")
        self.assertRegex(workflow, r"release-candidate/")
        self.assertRegex(workflow, r"assert_ref_state")
        if "image-amd64" in workflow:
            self.assertIn("image-amd64, image-arm64", job_block(workflow, "prepare-draft"))
            self.assertIn("Smoke-test amd64", workflow)
            self.assertIn("Smoke-test arm64", workflow)
        if "smoke-release-apk.sh" in workflow:
            publish = job_block(workflow, "prepare-draft")
            self.assertLess(
                publish.index("scripts/smoke-release-apk.sh"),
                publish.index("gh release upload"),
            )
        if "smoke-windows-backend.mjs" in workflow:
            publish = job_block(workflow, "prepare-draft")
            self.assertIn("validate-windows", publish.splitlines()[0:8].__str__())
            self.assertLess(
                publish.index("scripts/smoke-windows-backend.mjs"),
                publish.index("gh release upload"),
            )

    def test_anonymous_image_check_replaces_visibility_api(self) -> None:
        workflow = RELEASE.read_text(encoding="utf-8")
        publish = job_block(workflow, "prepare-draft")
        anonymous_verify = publish.split(
            "      - name: Verify the version tag is anonymously pullable", 1
        )[1].split("      - name:", 1)[0]

        self.assertNotIn("gh api --method PATCH", publish)
        self.assertIn("docker logout ghcr.io", anonymous_verify)
        self.assertIn("docker buildx imagetools inspect", anonymous_verify)
        self.assertIn("must be public before release", anonymous_verify)
        self.assertLess(
            publish.index("Verify the version tag is anonymously pullable"),
            publish.index("Upload and verify the release manifest"),
        )

    def test_arm64_image_uses_a_native_arm64_runner(self) -> None:
        workflow = RELEASE.read_text(encoding="utf-8")
        arm64 = job_block(workflow, "image-arm64")

        self.assertRegex(arm64, r"(?m)^    runs-on: ubuntu-24\.04-arm$")
        self.assertNotIn("docker/setup-qemu-action@", arm64)

    def test_release_compose_smokes_the_image_that_will_be_published(self) -> None:
        workflow = RELEASE.read_text(encoding="utf-8")
        amd64 = job_block(workflow, "image-amd64")
        self.assertIn("release_image_runs_compose_smoke: true", job_block(workflow, "validate"))
        self.assertIn("tags: zenstream:amd64", amd64)
        self.assertIn("ZENSTREAM_IMAGE: zenstream:amd64", amd64)
        self.assertLess(amd64.index("smoke-docker.sh --prebuilt"), amd64.index("docker save"))
        self.assertIn("image-amd64", job_block(workflow, "prepare-draft"))

    def test_candidate_ref_cleanup_receives_candidate_ref(self) -> None:
        workflow = RELEASE.read_text(encoding="utf-8")
        promote = job_block(workflow, "promote")
        cleanup_step = promote.split(
            "      - name: Clean up the verified candidate ref", 1
        )[1]

        self.assertIn(
            "CANDIDATE_REF: ${{ needs.candidate.outputs.candidate_ref }}",
            cleanup_step,
        )
        self.assertIn(
            'delete_candidate_ref "$CANDIDATE_REF" "$CANDIDATE_SHA"',
            cleanup_step,
        )

    def test_reusable_ci_checks_explicit_candidate_sha(self) -> None:
        ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        self.assertRegex(ci, r"workflow_call:")
        self.assertRegex(ci, r"candidate_sha:")
        self.assertRegex(ci, r"ref:.*inputs\.candidate_sha")
        self.assertNotRegex(ci, r"format --write|spotlessApply")
        if (ROOT / ".github" / "workflows" / "coverage.yml").is_file():
            coverage = (ROOT / ".github" / "workflows" / "coverage.yml").read_text(
                encoding="utf-8"
            )
            windows = (
                ROOT / ".github" / "workflows" / "windows-launcher.yml"
            ).read_text(encoding="utf-8")
            for workflow in (coverage, windows):
                self.assertRegex(workflow, r"workflow_call:")
                self.assertRegex(workflow, r"candidate_sha:")
                self.assertRegex(workflow, r"ref:.*inputs\.candidate_sha")

    def test_reviewed_draft_publishes_verified_artifacts_without_rebuilding(self) -> None:
        workflow = RELEASE.read_text(encoding="utf-8")
        prepare = job_block(workflow, "prepare-draft")
        publish = job_block(workflow, "promote")
        self.assertIn("create_release_draft", prepare)
        self.assertIn("seal_release_draft", prepare)
        self.assertNotIn("publish_release_draft", prepare)
        self.assertNotIn("sync_preview_branch", prepare)
        preview = publish.split(
            "      - name: Update the preview branch", 1
        )[1].split("      - name:", 1)[0]
        self.assertIn("source .release-workflow/scripts/release-candidate.sh", preview)
        self.assertNotIn("if:", preview)
        self.assertLess(
            publish.index('publish_release_draft "$TAG"'),
            publish.index("sync_preview_branch"),
        )
        self.assertLess(
            publish.index("      - name: Promote"),
            publish.index("sync_preview_branch"),
        )
        self.assertLess(
            publish.index("verify_release_draft_assets"),
            publish.index('publish_release_draft "$TAG"'),
        )
        self.assertIn("if: ${{ !contains(needs.candidate.outputs.tag, '-rc.') }}", publish)
        self.assertIn('"image": "ghcr.io/loco-cto/zenstream:$TAG"', prepare)
        self.assertEqual(publish.count("!contains(needs.candidate.outputs.tag, '-rc.')"), 3)
        self.assertLess(
            publish.index('publish_release_draft "$TAG"'),
            publish.index("      - name: Promote"),
        )

class DockerSmokeScriptTest(unittest.TestCase):
    def run_smoke(self, expected_url, *args, orchestrator_url=None):
        with tempfile.TemporaryDirectory() as temporary:
            tools = Path(temporary)
            docker = tools / "docker"
            docker.write_text(
                "#!/bin/sh\n"
                'case " $* " in\n'
                '  *" up "*)\n'
                '    test "${ZENSTREAM_ORCHESTRATOR_URL:-}" = "$EXPECTED_URL" || exit 41\n'
                '    test "$ZENSTREAM_PORT" = 19086 || exit 42\n'
                '    printf "%s\\n" "$*" > "$DOCKER_ARGS";;\n'
                'esac\n',
                encoding="utf-8",
            )
            docker.chmod(0o755)
            curl = tools / "curl"
            curl.write_text(
                "#!/bin/sh\n"
                "while [ \"$#\" -gt 1 ]; do\n"
                '  case "$1" in\n'
                '    --dump-header) headers="$2"; shift;;\n'
                '    --output) body="$2"; shift;;\n'
                "  esac\n"
                "  shift\n"
                "done\n"
                'case "$1" in\n'
                "  */icon.png) status=206;;\n"
                "  */library/indexing-smoke/\\?from=smoke|*/_next/static/test.js/) status=308;;\n"
                "  */robots.txt) status=404;;\n"
                "  *) status=200;;\n"
                "esac\n"
                'if [ -n "$headers" ]; then\n'
                '  cat > "$headers" <<\'EOF\'\n'
                "X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex\n"
                "Referrer-Policy: no-referrer\n"
                "Location: /library/indexing-smoke?from=smoke\n"
                "EOF\n"
                "fi\n"
                'if [ -n "$body" ]; then\n'
                '  cat > "$body" <<\'EOF\'\n'
                '<meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex">\n'
                '<meta name="referrer" content="no-referrer">\n'
                '<script src="/_next/static/test.js"></script>\n'
                "EOF\n"
                "fi\n"
                'printf %s "$status"\n',
                encoding="utf-8",
            )
            curl.chmod(0o755)
            docker_args = tools / "docker-args"
            env = {
                "PATH": f"{tools}{os.pathsep}{os.environ['PATH']}",
                "EXPECTED_URL": expected_url,
                "DOCKER_ARGS": str(docker_args),
                "NEXT_PUBLIC_ZSO_URL": "http://legacy.example.test:9090",
                "ZENSTREAM_IMAGE": "zenstream:test",
            }
            if orchestrator_url is not None:
                env["ZENSTREAM_ORCHESTRATOR_URL"] = orchestrator_url
            result = subprocess.run(
                ["bash", "scripts/smoke-docker.sh", *args],
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                timeout=5,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("served / with HTTP 200", result.stdout)
            return docker_args.read_text(encoding="utf-8")

    def test_local_smoke_exports_the_compose_default_url(self):
        for value in (None, ""):
            with self.subTest(orchestrator_url=value):
                args = self.run_smoke(
                    "http://127.0.0.1:9088", orchestrator_url=value
                )
                self.assertIn("up --build --detach zenstream", args)

    def test_prebuilt_smoke_preserves_the_configured_url(self):
        url = "https://orchestrator.example.test:9443/zenstream"
        args = self.run_smoke(url, "--prebuilt", orchestrator_url=url)
        self.assertIn("up --no-build --pull never --detach zenstream", args)


if __name__ == "__main__":
    unittest.main()
