-- Ensure every existing user has an income "Lainnya" category so uncategorised
-- income transactions default to "Lainnya" just like expenses.

INSERT INTO categories (user_id, name, icon, type)
SELECT u.id, 'Lainnya', 'dots', 'income'
FROM users u
WHERE NOT EXISTS (
    SELECT 1 FROM categories c
    WHERE c.user_id = u.id AND c.type = 'income' AND LOWER(c.name) = 'lainnya'
);
