import { describe, expect, test } from "bun:test";
import {
  collectPluginStats,
  loadOfficialTargets,
  parseNextLink,
  summarizeReleases,
} from "./collect-stats.mjs";

const jsonResponse = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json", ...headers },
});

describe("collect-stats", () => {
  test("sums main.js downloads across non-draft releases and ignores manifest.json update checks", () => {
    const summary = summarizeReleases([
      {
        tag_name: "v1.2.0",
        draft: false,
        prerelease: false,
        published_at: "2026-11-20T12:00:00Z",
        assets: [
          { name: "manifest.json", download_count: 9000 },
          { name: "main.js", download_count: 120 },
          { name: "styles.css", download_count: 115 },
        ],
      },
      {
        tag_name: "v1.1.0",
        draft: false,
        prerelease: false,
        published_at: "2026-10-10T08:00:00Z",
        assets: [
          { name: "manifest.json", download_count: 4000 },
          { name: "main.js", download_count: 80 },
        ],
      },
      {
        tag_name: "v1.3.0-rc.1",
        draft: false,
        prerelease: true,
        published_at: "2026-11-25T12:00:00Z",
        assets: [
          { name: "main.js", download_count: 5 },
        ],
      },
      {
        tag_name: "v1.4.0-draft",
        draft: true,
        prerelease: false,
        published_at: "2026-12-01T12:00:00Z",
        assets: [
          { name: "main.js", download_count: 999 },
        ],
      },
    ]);

    expect(summary).toEqual({
      downloads: 205,
      updatedAt: "2026-11-20T12:00:00.000Z",
    });
  });

  test("uses manifest.json downloads for theme targets and falls back to prerelease timestamp when no stable release exists", () => {
    const summary = summarizeReleases([
      {
        tag_name: "v0.1.0-beta.1",
        draft: false,
        prerelease: true,
        published_at: "2026-11-01T00:00:00Z",
        assets: [
          { name: "manifest.json", download_count: 42 },
        ],
      },
    ], { isTheme: true });

    expect(summary).toEqual({
      downloads: 42,
      updatedAt: "2026-11-01T00:00:00.000Z",
    });
  });

  test("parses GitHub API next link headers safely", () => {
    expect(parseNextLink(
      '<https://api.github.com/repositories/1/releases?per_page=100&page=2>; rel="next", <https://api.github.com/repositories/1/releases?per_page=100&page=3>; rel="last"',
    )).toBe("https://api.github.com/repositories/1/releases?per_page=100&page=2");
    expect(parseNextLink('<https://evil.example/releases?page=2>; rel="next"')).toBeNull();
  });

  test("collects official and community targets, paginates releases, and retains previous stats on transient errors", async () => {
    const page1 = Array.from({ length: 100 }, (_, index) => ({
      tag_name: `v1.0.${index}`,
      draft: false,
      prerelease: false,
      published_at: "2026-11-15T10:00:00Z",
      assets: [{ name: "main.js", download_count: 1 }],
    }));
    const request = async (url) => {
      const target = String(url);
      if (target === "https://api.github.com/repos/tianma-if/edgeever-tasks/releases?per_page=100") {
        return jsonResponse(page1, 200, {
          link: '<https://api.github.com/repos/tianma-if/edgeever-tasks/releases?per_page=100&page=2>; rel="next"',
        });
      }
      if (target === "https://api.github.com/repos/tianma-if/edgeever-tasks/releases?per_page=100&page=2") {
        return jsonResponse([
          {
            tag_name: "v0.1.0",
            draft: false,
            prerelease: false,
            published_at: "2026-09-01T00:00:00Z",
            assets: [{ name: "main.js", download_count: 25 }],
          },
        ]);
      }
      if (target === "https://api.github.com/repos/example/broken/releases?per_page=100") {
        return jsonResponse({ message: "server error" }, 502);
      }
      return jsonResponse([], 404);
    };

    const result = await collectPluginStats({
      targets: [
        { id: "org.edgeever.tasks", repositoryUrl: "https://github.com/tianma-if/edgeever-tasks", isTheme: false },
        { id: "com.example.broken", repositoryUrl: "https://github.com/example/broken", isTheme: false },
      ],
      previousPlugins: {
        "com.example.broken": { downloads: 19, updatedAt: "2026-10-01T00:00:00.000Z" },
      },
      request,
      token: "",
      updatedAt: "2026-12-02T00:00:00.000Z",
    });

    expect(result.errors).toEqual([
      { id: "com.example.broken", error: "GitHub releases request failed with HTTP 502." },
    ]);
    expect(result.stats).toEqual({
      statsVersion: "1",
      updatedAt: "2026-12-02T00:00:00.000Z",
      plugins: {
        "com.example.broken": {
          downloads: 19,
          updatedAt: "2026-10-01T00:00:00.000Z",
        },
        "org.edgeever.tasks": {
          downloads: 125,
          updatedAt: "2026-11-15T10:00:00.000Z",
        },
      },
    });
  });

  test("loads official github targets from a registry URL", async () => {
    const targets = await loadOfficialTargets("https://raw.githubusercontent.com/tianma-if/edgeever/main/apps/web/public/extensions/registry.json", {
      request: async () => jsonResponse({
        registryVersion: "1",
        updatedAt: "2026-11-01T00:00:00.000Z",
        entries: [
          {
            id: "org.edgeever.tasks",
            distribution: { type: "github", repositoryUrl: "https://github.com/tianma-if/edgeever-tasks" },
          },
          {
            id: "org.edgeever.custom",
            distribution: { type: "manifest", manifestUrl: "https://example.com/manifest.json" },
          },
        ],
      }),
    });
    expect(targets).toEqual([
      {
        id: "org.edgeever.tasks",
        repositoryUrl: "https://github.com/tianma-if/edgeever-tasks",
        isTheme: false,
      },
    ]);
  });
});
