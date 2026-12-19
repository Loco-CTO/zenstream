// Run with pnpm dev in another terminal and Chromium installed via pnpm exec playwright install chromium.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_ORIGIN ?? "http://127.0.0.1:3000";
const browser = await chromium.launch();
const movies = "/library?libraryId=movies&sortBy=title&sortOrder=ascending";
const libraries = [
	{ id: "shows", name: "Shows", type: "tv_series" },
	{ id: "movies", name: "Movies", type: "movies" },
];

// Force a network read even when revisiting a recently loaded query.
async function expireCatalog(page) {
	await page.evaluate(() => {
		const now = Date.now;
		Date.now = () => now() + 60000;
	});
}

async function open(path, saved = {}) {
	const page = await browser.newPage({ serviceWorkers: "block" });
	await page
		.context()
		.addCookies([{ url: origin, name: "userId", value: "tester" }]);
	await page.addInitScript((prefs) => {
		for (const [id, sort] of Object.entries(prefs))
			localStorage.setItem(
				"zenstream:tester:sort:library:" + id,
				JSON.stringify(sort),
			);
	}, saved);
	const requests = [];
	let refreshed = false;
	page.on("pageerror", (error) => console.error(error.message));
	await page.route("**/api/**", async (route) => {
		const { pathname, searchParams: p } = new URL(route.request().url());
		let json = {};
		if (pathname === "/api/auth/bootstrap")
			json = {
				user: { id: "tester", username: "Tester" },
				resourceTicket: "test",
			};
		if (pathname === "/api/catalog/libraries") json = { libraries };
		if (pathname === "/api/catalog/items" && p.has("libraryId")) {
			const id = p.get("libraryId"),
				by = p.get("sortBy"),
				order = p.get("sortOrder"),
				number = Number(p.get("page"));
			requests.push([id, by, order, number]);
			const items = Array.from({ length: 45 }, (_, i) => {
				const n =
					(i + ({ title: 0, added: 10, year: 20, lastAdded: 30 }[by] ?? 5)) % 45;
				return {
					id: id + n,
					libraryId: id,
					type: id === "movies" ? "movie" : "series",
					metadata: {
						title:
							id + " " + String(n).padStart(2, "0") + (refreshed ? " updated" : ""),
					},
				};
			});
			if (order === "descending") items.reverse();
			json = { items: items.slice((number - 1) * 40, number * 40), total: 45 };
		}
		await route.fulfill({ json });
	});
	await page.goto(origin + path, {
		timeout: 120000,
		waitUntil: "domcontentloaded",
	});
	async function check(id, by, order, first, second, number = 1) {
		const expected = [id, by, order, number];
		const pair = [id + " " + first, id + " " + second];
		const grid = page.getByTestId("virtual-media-grid");
		await grid
			.getByText(pair[0] + (refreshed ? " updated" : ""), { exact: true })
			.first()
			.waitFor();
		assert.deepEqual(requests.splice(0), [expected]);
		const actual = (await grid.innerText()).match(/(movies|shows) \d\d/g) ?? [];
		assert.deepEqual(number === 1 ? actual.slice(0, 2) : actual.slice(-2), pair);
	}
	async function refresh() {
		refreshed = true;
		await expireCatalog(page);
		await page.evaluate(() =>
			window.dispatchEvent(
				new CustomEvent("zenstream:catalog-changed", {
					detail: { libraryId: "movies", reason: "refresh" },
				}),
			),
		);
	}
	return { page, check, refresh };
}

try {
	for (const saved of [
		{},
		{
			movies: { sortBy: "year", sortOrder: "Descending" },
			shows: { sortBy: "lastAdded", sortOrder: "Ascending" },
		},
	]) {
		const { page, check, refresh } = await open(movies, saved);
		await check("movies", "title", "ascending", "00", "01");
		if (saved.shows) {
			await page.getByRole("button", { name: "Shows", exact: true }).click();
			await check("shows", "lastAdded", "ascending", "30", "31");
			await expireCatalog(page);
			await page.getByRole("button", { name: "Movies", exact: true }).click();
			await check("movies", "title", "ascending", "00", "01");
			await page.waitForURL((url) => url.searchParams.get("sortBy") === "title");
		}
		await page.evaluate(() =>
			window.scrollTo(0, document.documentElement.scrollHeight),
		);
		await check("movies", "title", "ascending", "43", "44", 2);
		await page.evaluate(() => window.scrollTo(0, 0));
		await page.reload();
		await check("movies", "title", "ascending", "00", "01");
		await refresh();
		await check("movies", "title", "ascending", "00", "01");
		await page.close();
	}
	for (const query of [
		"sortBy=bogus&sortOrder=ascending",
		"sortBy=lastAdded&sortOrder=ascending",
		"sortBy=title&sortOrder=wrong",
	]) {
		const { page, check } = await open("/library?libraryId=movies&" + query);
		await check("movies", "added", "descending", "09", "08");
		await page.close();
	}
	const { page, check } = await open(movies);
	await check("movies", "title", "ascending", "00", "01");
	await page.evaluate(() =>
		history.pushState(
			null,
			"",
			"/library?libraryId=movies&sortBy=year&sortOrder=descending",
		),
	);
	await check("movies", "year", "descending", "19", "18");

	for (const direction of ["back", "forward"]) {
		await expireCatalog(page);
		if (direction === "back") {
			await page.goBack();
			await check("movies", "title", "ascending", "00", "01");
		} else {
			await page.goForward();
			await check("movies", "year", "descending", "19", "18");
		}
	}
} finally {
	await browser.close();
}
