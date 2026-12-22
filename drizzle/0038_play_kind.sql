ALTER TABLE "plays" ADD COLUMN "kind" text DEFAULT 'play' NOT NULL;--> statement-breakpoint
-- Plays already read: a drawing with no play type is a formation when the page reader said so,
-- or when it is an offensive lineup (7 or more players) with nobody given a job.
UPDATE "plays" SET "kind" = 'formation'
WHERE "side" = 'offense'
  AND "play_type" = 'unknown'
  AND jsonb_typeof("data"->'players') = 'array'
  AND jsonb_array_length("data"->'players') > 0
  AND (
    "ai_raw"->'drawing'->>'kind' = 'formation'
    OR (
      jsonb_array_length("data"->'players') >= 7
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements("data"->'players') AS p
        WHERE jsonb_typeof(p->'route') = 'object'
           OR jsonb_typeof(p->'block') = 'object'
           OR (jsonb_typeof(p->'path') = 'array' AND jsonb_array_length(p->'path') > 1)
      )
    )
  );
