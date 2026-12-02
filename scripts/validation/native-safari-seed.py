"""Create a disposable authenticated catalog. Never print the fixture credentials."""
import json
import os
import time
from pathlib import Path

import httpx
from app.config import Config
from app.models.account import Account
from app.models.admin import Admin

password = os.environ["ZEN_SAFARI_PASSWORD"]
lab = Path(os.environ["ZEN_SAFARI_LAB"])
db = Config().database
db.execute(
    "INSERT INTO admins(username,password,is_root,disabled,password_scheme) VALUES(?,?,1,0,'argon2id')",
    ("safari-fixture-admin", Admin.hash_password(password)),
)
with httpx.Client(base_url="http://127.0.0.1:49711", trust_env=False, timeout=8) as client:
    response = client.post(
        "/api/admin/login", headers={"Username": "safari-fixture-admin", "Password": password}
    )
    response.raise_for_status()
    user = Account().create("safari-fixture-user", password)
    libraries = {}
    for name, kind in (("music", "music"), ("movies", "movies")):
        response = client.post(
            "/api/admin/libraries",
            headers={"Origin": "http://127.0.0.1:49711"},
            json={
                "name": "Safari fixture " + name,
                "type": kind,
                "directory": str(lab / "media" / name),
                "watchEnabled": False,
            },
        )
        response.raise_for_status()
        libraries[name] = response.json()["id"]
        db.execute(
            "INSERT INTO user_library_access(user_id,library_id,created_at) VALUES(?,?,CURRENT_TIMESTAMP)",
            (user["id"], libraries[name]),
        )

for _ in range(90):
    selections = {}
    for label, name, kind in (("album", "music", "release"), ("movie", "movies", "movie")):
        matches = db.read_execute(
            "SELECT id FROM library_entities WHERE library_id=? AND entity_type=?",
            (libraries[name], kind),
        )
        if len(matches) == 1:
            selections[label] = matches[0][0]
    tracks = db.read_execute(
        "SELECT id FROM library_entities WHERE library_id=? AND entity_type='track'",
        (libraries["music"],),
    )
    if len(selections) == 2 and len(tracks) == 2:
        (lab / "ids.json").write_text(json.dumps(selections), encoding="utf-8")
        break
    time.sleep(1)
else:
    raise RuntimeError("Disposable synthetic fixtures did not finish scanning")
