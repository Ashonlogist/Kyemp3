-- What a product is made of, its size and so on, as [{name, value}], and more
-- pictures besides the main one, as a list of addresses.
ALTER TABLE pools ADD COLUMN details TEXT;
ALTER TABLE pools ADD COLUMN images TEXT;
