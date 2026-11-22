import { describe, expect, test } from "vitest";
import { env } from "cloudflare:test";

interface PlanRow {
  detail: string;
}

async function plan(sql: string): Promise<string> {
  const result = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).all<PlanRow>();
  return result.results.map((row) => row.detail).join("\n");
}

describe("hot query plans", () => {
  test("caption lookup uses the covering partial index", async () => {
    const detail = await plan(
      `SELECT * FROM captions
       WHERE video_id = 'dQw4w9WgXcQ' AND language = 'en' AND status = 'published'
       ORDER BY score DESC, created_at ASC LIMIT 5`,
    );
    expect(detail).toContain("idx_caption_lookup");
  });

  test("user submissions and vote totals use their indexes", async () => {
    const own = await plan(
      `SELECT * FROM captions WHERE user_id = 'user' ORDER BY created_at DESC LIMIT 100`,
    );
    expect(own).toContain("idx_caption_user");

    const votes = await plan(`SELECT COUNT(*) FROM votes WHERE caption_id = 'caption'`);
    expect(votes).toContain("idx_votes_caption");
  });
});
