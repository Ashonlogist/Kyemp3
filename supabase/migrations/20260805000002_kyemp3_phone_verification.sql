DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='profiles' AND column_name='phone_verified'
  ) THEN
    ALTER TABLE profiles
      ADD COLUMN phone_verified boolean NOT NULL DEFAULT false,
      ADD COLUMN otp_secret text;
  END IF;
END $$;