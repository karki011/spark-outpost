WITH placeholder AS (
  SELECT c.id
  FROM conversations c
  JOIN projects p ON p.camp_conversation_id = c.id
  WHERE c.title_source = 'user'
    AND (c.title = 'Camp conversation' OR starts_with(c.title, 'Camp conversation · '))
), first_line AS (
  SELECT ph.id,
    btrim(split_part(btrim(m.content), E'\n', 1)) AS line
  FROM placeholder ph
  LEFT JOIN LATERAL (
    SELECT m.content FROM messages m
    WHERE m.conversation_id = ph.id AND m.role = 'user'
    ORDER BY m.created_at, m.id LIMIT 1
  ) m ON true
), clipped AS (
  SELECT id,
    CASE
      WHEN line IS NULL OR line = '' THEN 'New chat'
      WHEN length(line) <= 40 THEN line
      WHEN 40 - strpos(reverse(left(line, 40)), ' ') > 20
        THEN rtrim(left(line, 40 - strpos(reverse(left(line, 40)), ' '))) || U&'\2026'
      ELSE rtrim(left(line, 39)) || U&'\2026'
    END AS title
  FROM first_line
)
UPDATE conversations c SET title = clipped.title, title_source = 'message'
FROM clipped WHERE clipped.id = c.id;
