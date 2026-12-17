import { FeedView } from "@/app/components/feed-view";

// Family feed: the same shared view as /staff — RLS scopes the rows to the
// signed-in parent's linked children (SPEC 12 policies), so no extra
// filtering happens here.
export default function FamilyFeedPage() {
  return <FeedView />;
}
