-- One ID check at a time for each person.
CREATE UNIQUE INDEX verification_one_pending ON verification_requests (user_id) WHERE status = 'pending';
