import { TwitterApi } from "twitter-api-v2";
import { OAuth2Config, TokenData, TwitterApiError } from "./types.js";
import * as fs from "fs";
import * as path from "path";

const TOKEN_FILE = path.join(
  process.env.HOME || process.env.USERPROFILE || ".",
  ".x-mcp-tokens.json"
);

type ReadBackend = "twitter" | "xquik";

interface XquikTweet {
  id: string;
  text: string;
  createdAt?: string;
  url?: string;
  likeCount?: number;
  retweetCount?: number;
  replyCount?: number;
  viewCount?: number;
  author?: XquikAuthor | null;
}

interface XquikAuthor {
  username?: string;
  name?: string;
}

interface XquikTweetResponse {
  tweet: XquikTweet;
  author?: XquikAuthor | null;
}

interface XquikTweetsResponse {
  tweets?: XquikTweet[];
}

interface XquikUser {
  id: string;
  username: string;
  name?: string;
  description?: string;
  followers?: number;
  following?: number;
  statusesCount?: number;
  createdAt?: string;
  profilePicture?: string;
  verified?: boolean;
}

interface XquikUsersResponse {
  users?: XquikUser[];
}

export class TwitterClient {
  private client: TwitterApi;
  private authClient: TwitterApi;
  private config: OAuth2Config;
  private userId: string | null = null;
  private readBackend: ReadBackend;
  private xquikApiKey?: string;
  private xquikBaseUrl: string;

  constructor(config: OAuth2Config) {
    this.config = config;
    this.client = new TwitterApi(config.accessToken);
    this.authClient = new TwitterApi({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });
    this.readBackend =
      process.env.X_MCP_READ_BACKEND === "xquik" ? "xquik" : "twitter";
    this.xquikApiKey = process.env.XQUIK_API_KEY;
    this.xquikBaseUrl = (
      process.env.XQUIK_BASE_URL || "https://xquik.com/api/v1"
    ).replace(/\/+$/, "");
  }

  /** Refresh access token if a refresh token is available */
  private async refreshIfNeeded(): Promise<void> {
    const tokens = this.loadTokens();
    if (!tokens?.refreshToken) return;
    if (tokens.expiresAt && Date.now() < tokens.expiresAt - 60_000) return;

    try {
      const {
        accessToken: newAccess,
        refreshToken: newRefresh,
        expiresIn,
      } = await this.authClient.refreshOAuth2Token(tokens.refreshToken);

      this.client = new TwitterApi(newAccess);
      this.saveTokens({
        accessToken: newAccess,
        refreshToken: newRefresh,
        expiresAt: Date.now() + (expiresIn ?? 7200) * 1000,
      });
    } catch {
      // If refresh fails, continue with current token
    }
  }

  private loadTokens(): TokenData | null {
    try {
      if (fs.existsSync(TOKEN_FILE)) {
        return JSON.parse(fs.readFileSync(TOKEN_FILE, "utf-8"));
      }
    } catch {
      // ignore
    }
    return null;
  }

  private saveTokens(tokens: TokenData): void {
    try {
      fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2), {
        mode: 0o600,
      });
    } catch {
      // ignore
    }
  }

  /** Get authenticated user's ID (cached) */
  private async getMyUserId(): Promise<string> {
    if (this.userId) return this.userId;
    await this.refreshIfNeeded();
    const me = await this.client.v2.me();
    this.userId = me.data.id;
    return this.userId;
  }

  // ─── Tools ───────────────────────────────────────────────

  private useXquikReads(): boolean {
    return this.readBackend === "xquik";
  }

  private async xquikGet<T>(
    endpoint: string,
    params: Record<string, string | number | boolean | undefined> = {}
  ): Promise<T> {
    if (!this.xquikApiKey) {
      throw new TwitterApiError("XQUIK_API_KEY is required for Xquik reads");
    }

    const url = new URL(`${this.xquikBaseUrl}${endpoint}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "x-api-key": this.xquikApiKey,
      },
    });
    const text = await response.text();
    let data: unknown = {};

    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new TwitterApiError(
        `Xquik request failed: ${text || "Invalid JSON response"}`,
        response.status,
        text
      );
    }

    if (!response.ok) {
      throw new TwitterApiError(
        `Xquik request failed: ${this.xquikErrorMessage(data, text)}`,
        response.status,
        data
      );
    }

    return data as T;
  }

  private xquikErrorMessage(data: unknown, fallback: string): string {
    if (data && typeof data === "object") {
      const record = data as Record<string, unknown>;
      if (typeof record.message === "string") return record.message;
      if (typeof record.error === "string") return record.error;
      if (record.error && typeof record.error === "object") {
        const nested = record.error as Record<string, unknown>;
        if (typeof nested.message === "string") return nested.message;
      }
    }
    return fallback || "Unknown Xquik API error";
  }

  private formatXquikTweet(tweet: XquikTweet, author?: XquikAuthor | null) {
    const tweetAuthor = tweet.author || author || null;
    return {
      id: tweet.id,
      text: tweet.text,
      author: tweetAuthor?.username
        ? {
            name: tweetAuthor.name || tweetAuthor.username,
            username: tweetAuthor.username,
          }
        : null,
      metrics: {
        like_count: tweet.likeCount,
        retweet_count: tweet.retweetCount,
        reply_count: tweet.replyCount,
        impression_count: tweet.viewCount,
      },
      createdAt: tweet.createdAt,
      url: tweet.url || `https://x.com/i/status/${tweet.id}`,
    };
  }

  private formatXquikUser(user: XquikUser) {
    return {
      id: user.id,
      username: user.username,
      name: user.name || user.username,
      description: user.description,
      profile_image_url: user.profilePicture,
      public_metrics: {
        followers_count: user.followers,
        following_count: user.following,
        tweet_count: user.statusesCount,
      },
      created_at: user.createdAt,
      verified: user.verified,
    };
  }

  private async searchTweetsFromXquik(query: string, maxResults: number) {
    const result = await this.xquikGet<XquikTweetsResponse>(
      "/x/tweets/search",
      {
        q: query,
        queryType: "Latest",
        limit: maxResults,
      }
    );
    return (result.tweets || []).map((tweet) => this.formatXquikTweet(tweet));
  }

  private async getTweetFromXquik(tweetId: string) {
    const result = await this.xquikGet<XquikTweetResponse>(
      `/x/tweets/${encodeURIComponent(tweetId)}`
    );
    return this.formatXquikTweet(result.tweet, result.author);
  }

  private async getUserByUsernameFromXquik(username: string) {
    const normalized = username.replace(/^@/, "").toLowerCase();
    const result = await this.xquikGet<XquikUsersResponse>("/x/users/search", {
      q: normalized,
    });
    const user = (result.users || []).find(
      (item) => item.username.toLowerCase() === normalized
    );
    if (!user) {
      throw new TwitterApiError(`Failed to get user: ${username} not found`);
    }
    return this.formatXquikUser(user);
  }

  private async getUserTweetsFromXquik(
    username: string,
    maxResults: number = 10
  ) {
    const user = await this.getUserByUsernameFromXquik(username);
    const result = await this.xquikGet<XquikTweetsResponse>(
      `/x/users/${encodeURIComponent(user.id)}/tweets`,
      {
        limit: maxResults,
        includeReplies: false,
        includeParentTweet: false,
      }
    );
    return (result.tweets || []).map((tweet) => this.formatXquikTweet(tweet));
  }

  async postTweet(
    text: string,
    options?: { replyToTweetId?: string; quoteTweetId?: string }
  ) {
    await this.refreshIfNeeded();
    try {
      const params: Record<string, unknown> = { text };
      if (options?.replyToTweetId) {
        params.reply = { in_reply_to_tweet_id: options.replyToTweetId };
      }
      if (options?.quoteTweetId) {
        params.quote_tweet_id = options.quoteTweetId;
      }
      const result = await this.client.v2.tweet(params as any);
      return {
        id: result.data.id,
        text: result.data.text,
        url: `https://x.com/i/status/${result.data.id}`,
      };
    } catch (err: any) {
      throw new TwitterApiError(
        `Failed to post tweet: ${err.message}`,
        err.code,
        err.data
      );
    }
  }

  async searchTweets(query: string, maxResults: number = 10) {
    if (this.useXquikReads()) {
      return this.searchTweetsFromXquik(query, maxResults);
    }

    await this.refreshIfNeeded();
    try {
      const result = await this.client.v2.search(query, {
        max_results: maxResults,
        expansions: ["author_id"],
        "tweet.fields": [
          "created_at",
          "public_metrics",
          "text",
          "author_id",
        ],
        "user.fields": ["username", "name", "verified"],
      });

      const users = new Map(
        (result.includes?.users || []).map((u) => [u.id, u])
      );

      return (result.data?.data || []).map((tweet) => {
        const author = users.get(tweet.author_id || "");
        return {
          id: tweet.id,
          text: tweet.text,
          author: author
            ? { name: author.name, username: author.username }
            : null,
          metrics: tweet.public_metrics,
          createdAt: tweet.created_at,
          url: `https://x.com/i/status/${tweet.id}`,
        };
      });
    } catch (err: any) {
      throw new TwitterApiError(
        `Search failed: ${err.message}`,
        err.code,
        err.data
      );
    }
  }

  async getTweet(tweetId: string) {
    if (this.useXquikReads()) {
      return this.getTweetFromXquik(tweetId);
    }

    await this.refreshIfNeeded();
    try {
      const result = await this.client.v2.singleTweet(tweetId, {
        expansions: ["author_id"],
        "tweet.fields": [
          "created_at",
          "public_metrics",
          "text",
          "author_id",
        ],
        "user.fields": ["username", "name"],
      });

      const author = result.includes?.users?.[0];
      return {
        id: result.data.id,
        text: result.data.text,
        author: author
          ? { name: author.name, username: author.username }
          : null,
        metrics: result.data.public_metrics,
        createdAt: result.data.created_at,
        url: `https://x.com/i/status/${result.data.id}`,
      };
    } catch (err: any) {
      throw new TwitterApiError(
        `Failed to get tweet: ${err.message}`,
        err.code,
        err.data
      );
    }
  }

  async getMyProfile() {
    await this.refreshIfNeeded();
    try {
      const result = await this.client.v2.me({
        "user.fields": [
          "username",
          "name",
          "description",
          "profile_image_url",
          "public_metrics",
          "created_at",
          "verified",
        ],
      });
      return result.data;
    } catch (err: any) {
      throw new TwitterApiError(
        `Failed to get profile: ${err.message}`,
        err.code,
        err.data
      );
    }
  }

  async getUserByUsername(username: string) {
    if (this.useXquikReads()) {
      return this.getUserByUsernameFromXquik(username);
    }

    await this.refreshIfNeeded();
    try {
      const result = await this.client.v2.userByUsername(username, {
        "user.fields": [
          "username",
          "name",
          "description",
          "profile_image_url",
          "public_metrics",
          "created_at",
          "verified",
        ],
      });
      return result.data;
    } catch (err: any) {
      throw new TwitterApiError(
        `Failed to get user: ${err.message}`,
        err.code,
        err.data
      );
    }
  }

  async getHomeTimeline(maxResults: number = 20) {
    await this.refreshIfNeeded();
    try {
      const userId = await this.getMyUserId();
      const result = await this.client.v2.homeTimeline({
        max_results: maxResults,
        expansions: ["author_id"],
        "tweet.fields": [
          "created_at",
          "public_metrics",
          "text",
          "author_id",
        ],
        "user.fields": ["username", "name"],
      });

      const users = new Map(
        (result.includes?.users || []).map((u) => [u.id, u])
      );

      return (result.data?.data || []).map((tweet) => {
        const author = users.get(tweet.author_id || "");
        return {
          id: tweet.id,
          text: tweet.text,
          author: author
            ? { name: author.name, username: author.username }
            : null,
          metrics: tweet.public_metrics,
          createdAt: tweet.created_at,
          url: `https://x.com/i/status/${tweet.id}`,
        };
      });
    } catch (err: any) {
      throw new TwitterApiError(
        `Failed to get timeline: ${err.message}`,
        err.code,
        err.data
      );
    }
  }

  async likeTweet(tweetId: string) {
    await this.refreshIfNeeded();
    try {
      const userId = await this.getMyUserId();
      await this.client.v2.like(userId, tweetId);
      return { success: true, tweetId };
    } catch (err: any) {
      throw new TwitterApiError(
        `Failed to like tweet: ${err.message}`,
        err.code,
        err.data
      );
    }
  }

  async retweet(tweetId: string) {
    await this.refreshIfNeeded();
    try {
      const userId = await this.getMyUserId();
      await this.client.v2.retweet(userId, tweetId);
      return { success: true, tweetId };
    } catch (err: any) {
      throw new TwitterApiError(
        `Failed to retweet: ${err.message}`,
        err.code,
        err.data
      );
    }
  }

  async replyToTweet(tweetId: string, text: string) {
    return this.postTweet(text, { replyToTweetId: tweetId });
  }

  async getUserTweets(username: string, maxResults: number = 10) {
    if (this.useXquikReads()) {
      return this.getUserTweetsFromXquik(username, maxResults);
    }

    await this.refreshIfNeeded();
    try {
      const user = await this.client.v2.userByUsername(username);
      const result = await this.client.v2.userTimeline(user.data.id, {
        max_results: maxResults,
        "tweet.fields": ["created_at", "public_metrics", "text"],
      });
      return (result.data?.data || []).map((tweet) => ({
        id: tweet.id,
        text: tweet.text,
        metrics: tweet.public_metrics,
        createdAt: tweet.created_at,
        url: `https://x.com/i/status/${tweet.id}`,
      }));
    } catch (err: any) {
      throw new TwitterApiError(
        `Failed to get user tweets: ${err.message}`,
        err.code,
        err.data
      );
    }
  }
}
