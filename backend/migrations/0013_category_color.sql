-- Add optional color token key on categories so users can customize category colors (D-57).
ALTER TABLE categories ADD COLUMN color VARCHAR(24);
