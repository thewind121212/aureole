import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LibraryItem } from "@/lib/library";
import {
  buildRoomCatalog,
  filterRoomCatalog,
  indexRoomMedia,
  searchRoomMedia,
  suggestedRoomName,
} from "./roomMedia.ts";

const movie = {
  id: "movie",
  kind: "movie",
  name: "Đường về nhà",
  title: { id: 10, source_name: "The Last Road", name_vi: "Đường về nhà" },
  year: 2024,
} as LibraryItem;
const episode = {
  id: "episode",
  kind: "episode",
  show: "Thành phố ánh sáng",
  season: 2,
  episode: 7,
  episodeCode: "S02E07",
  name: "Bình minh",
} as LibraryItem;
const episode2 = {
  id: "episode-2",
  kind: "episode",
  show: "Thành phố ánh sáng",
  season: 2,
  episode: 8,
  episodeCode: "S02E08",
  name: "Hoàng hôn",
} as LibraryItem;

describe("watch room media", () => {
  const index = indexRoomMedia([movie, episode]);

  it("matches Vietnamese without accents, original names and years", () => {
    for (const query of ["DUONG ve", "Đường-về", "last road 2024"]) {
      assert.deepEqual(
        searchRoomMedia(index, query).map(({ item }) => item.id),
        ["movie"],
      );
    }
    assert.equal(searchRoomMedia(index, "last road 1999").length, 0);
    assert.equal(searchRoomMedia(index, " ").length, 2);
  });

  it("matches show, episode name and code in the same query", () => {
    assert.equal(searchRoomMedia(index, "thanh pho s02e07 binh")[0]?.item, episode);
    const episodes = indexRoomMedia([episode, { ...episode, episode: 17, episodeCode: "S02E17" }]);
    assert.deepEqual(
      searchRoomMedia(episodes, "anh sang tap 7").map(({ item }) => item),
      [episode],
    );
  });

  it("searches beyond the first page of a large library", () => {
    const items = Array.from({ length: 999 }, (_, id) => ({ ...movie, id: String(id) }));
    assert.equal(searchRoomMedia(indexRoomMedia([...items, episode]), "S02E07")[0]?.item, episode);
  });

  it("groups TV episodes into one show card for browsing, while surfacing direct episode queries", () => {
    const catalog = buildRoomCatalog([movie, episode, episode2]);
    assert.equal(catalog.movieCount, 1);
    assert.equal(catalog.showCount, 1);

    const all = filterRoomCatalog(catalog, "", "all");
    assert.deepEqual(
      all.map((entry) => entry.kind),
      ["item", "show"],
    );
    assert.equal(filterRoomCatalog(catalog, "", "movie").length, 1);
    assert.equal(filterRoomCatalog(catalog, "", "show").length, 1);

    // Searching by show title returns the grouped show card instead of flooding all episodes.
    const byShow = filterRoomCatalog(catalog, "thanh pho", "all");
    assert.equal(byShow.length, 1);
    assert.equal(byShow[0]?.kind, "show");

    // Searching by episode code, number, or episode-specific title surfaces the exact episode card.
    const byCode = filterRoomCatalog(catalog, "thanh pho S02E07", "all");
    assert.equal(byCode.length, 1);
    assert.equal(byCode[0]?.kind, "item");
    if (byCode[0]?.kind === "item") assert.equal(byCode[0].item.id, "episode");

    const byEpTitle = filterRoomCatalog(catalog, "hoang hon", "all");
    assert.equal(byEpTitle.length, 1);
    assert.equal(byEpTitle[0]?.kind, "item");
    if (byEpTitle[0]?.kind === "item") assert.equal(byEpTitle[0].item.id, "episode-2");
  });

  it("suggests localized names within the server limit", () => {
    assert.equal(suggestedRoomName(movie, true), "Cùng xem Đường về nhà");
    assert.equal(suggestedRoomName(episode, false), "Thành phố ánh sáng S02E07 Watch Party");
    assert.equal(suggestedRoomName({ ...movie, name: "a".repeat(100) }, true).length, 80);
  });
});
