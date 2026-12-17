export const SKILL_TAGS = ["Beginner","Intermediate","Advanced","Powerlifter","Bodybuilder","Olympic Lifter","CrossFitter","Endurance","Calisthenics","Yoga / Mobility"];

// What a post is about, picked when posting (stored in posts.muscle): a muscle group, or a type of post.
export const POST_MUSCLES = ["Chest","Back","Legs","Shoulders","Arms","Core","Cardio"];
export const POST_TYPES = ["PR","Content"]; // PR = personal-record lift, Content = general fitness content
// Feed/Clips filter: muscle filters also show untagged posts ("All"); PR and Content only show posts tagged with them.
export const matchesCategory = (tag, filter) =>
  !filter || filter === "All" || tag === filter || (!POST_TYPES.includes(filter) && (!tag || tag === "All"));
