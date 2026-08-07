/*
# Fix: allow cascade deletion of profiles/pools with follows & likes

The follows/likes count triggers run `AFTER INSERT OR DELETE` and do an
`UPDATE` against the parent row. When an admin deletes a user (or pool), the
`DELETE FROM profiles`/`DELETE FROM pools` cascades to follows/likes, and the
AFTER trigger then tries to `UPDATE` a parent row that is itself being
deleted by the current command. Postgres aborts with "tuple to be updated was
already modified by an operation triggered by the current command".

Making them deferred constraint triggers runs the count update at statement
end, when the cascaded parent row is already gone, so the UPDATE simply
matches zero rows.
*/

DROP TRIGGER IF EXISTS follows_count_trigger ON follows;
CREATE CONSTRAINT TRIGGER follows_count_trigger
  AFTER INSERT OR DELETE ON follows
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION update_follow_counts();

DROP TRIGGER IF EXISTS likes_pool_update ON likes;
CREATE CONSTRAINT TRIGGER likes_pool_update
  AFTER INSERT OR DELETE ON likes
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION update_pool_likes_count();
