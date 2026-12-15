UPDATE conversations c SET title = 'New chat', title_source = 'message'
FROM projects p
WHERE p.camp_conversation_id = c.id
  AND c.title_source = 'user'
  AND (c.title = 'Camp conversation' OR starts_with(c.title, 'Camp conversation · '));
