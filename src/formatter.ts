/** Format API responses into human-readable text for MCP */

export function formatTweet(tweet: {
  id: string;
  text: string;
  author?: { name: string; username: string } | null;
  metrics?: {
    like_count?: number;
    retweet_count?: number;
    reply_count?: number;
    impression_count?: number;
  } | null;
  createdAt?: string;
  url: string;
}): string {
  const lines: string[] = [];

  if (tweet.author) {
    lines.push(`@${tweet.author.username} (${tweet.author.name})`);
  }
  lines.push(tweet.text);

  if (tweet.metrics) {
    const m = tweet.metrics;
    const stats = [
      m.like_count !== undefined ? `${m.like_count} likes` : null,
      m.retweet_count !== undefined ? `${m.retweet_count} retweets` : null,
      m.reply_count !== undefined ? `${m.reply_count} replies` : null,
      m.impression_count !== undefined ? `${m.impression_count} views` : null,
    ]
      .filter(Boolean)
      .join(" | ");
    if (stats) lines.push(stats);
  }

  if (tweet.createdAt) {
    lines.push(`Posted: ${new Date(tweet.createdAt).toLocaleString()}`);
  }
  lines.push(tweet.url);

  return lines.join("\n");
}

export function formatTweetList(tweets: Array<Parameters<typeof formatTweet>[0]>): string {
  if (tweets.length === 0) return "No tweets found.";
  return tweets.map((t, i) => `--- Tweet ${i + 1} ---\n${formatTweet(t)}`).join("\n\n");
}

export function formatUser(user: {
  username?: string;
  name?: string;
  description?: string;
  public_metrics?: {
    followers_count?: number;
    following_count?: number;
    tweet_count?: number;
  };
  created_at?: string;
  profile_image_url?: string;
}): string {
  const lines: string[] = [];

  if (user.name) lines.push(`${user.name}`);
  if (user.username) lines.push(`@${user.username}`);
  if (user.description) lines.push(`Bio: ${user.description}`);

  if (user.public_metrics) {
    const m = user.public_metrics;
    lines.push(
      `Followers: ${m.followers_count ?? 0} | Following: ${m.following_count ?? 0} | Tweets: ${m.tweet_count ?? 0}`
    );
  }

  if (user.created_at) {
    lines.push(`Joined: ${new Date(user.created_at).toLocaleDateString()}`);
  }

  return lines.join("\n");
}

export function formatPostResult(result: {
  id: string;
  text: string;
  url: string;
}): string {
  return `Tweet posted successfully!\n\nText: ${result.text}\nURL: ${result.url}`;
}

export function formatActionResult(
  action: string,
  result: { success: boolean; tweetId: string }
): string {
  return result.success
    ? `${action} successful! Tweet: https://x.com/i/status/${result.tweetId}`
    : `${action} failed for tweet ${result.tweetId}`;
}
