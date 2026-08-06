/*
# Kyemp3 — Admin user deletion

Deleting a user removes their auth account; every related row (profile, pools
they organized, contributions, payments, notifications, follows, reviews,
messages, disputes) cascades from auth.users -> profiles -> children.

The only FK that would block a delete is verification_requests.reviewed_by
(an admin who reviewed a KYC request). Make it SET NULL so those records keep
their history without a hard reference.
*/

ALTER TABLE verification_requests
  DROP CONSTRAINT IF EXISTS verification_requests_reviewed_by_fkey;

ALTER TABLE verification_requests
  ADD CONSTRAINT verification_requests_reviewed_by_fkey
  FOREIGN KEY (reviewed_by) REFERENCES profiles(id) ON DELETE SET NULL;
