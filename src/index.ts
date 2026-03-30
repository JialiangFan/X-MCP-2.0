#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { TwitterClient } from "./twitter-client.js";
import { OAuth2ConfigSchema } from "./types.js";
import {
  formatTweet,
  formatTweetList,
  formatUser,
  formatPostResult,
  formatActionResult,
} from "./formatter.js";

function loadConfig() {
  const raw = {
    clientId: process.env.CLIENT_ID || "",
    clientSecret: process.env.CLIENT_SECRET || "",
    accessToken: process.env.ACCESS_TOKEN || "",
    refreshToken: process.env.REFRESH_TOKEN,
  };

  const result = OAuth2ConfigSchema.safeParse(raw);
  if (!result.success) {
    console.error("Missing required environment variables:");
    result.error.issues.forEach((issue) => {
      console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
    });
    console.error("");
    console.error("Required: CLIENT_ID, CLIENT_SECRET, ACCESS_TOKEN");
    console.error("Optional: REFRESH_TOKEN (for auto-refresh)");
    console.error("");
    console.error("Run 'npm run auth' to generate tokens via OAuth 2.0 PKCE flow.");
    process.exit(1);
  }

  return result.data;
}

async function main() {
  const config = loadConfig();
  const twitter = new TwitterClient(config);

  const server = new McpServer({
    name: "x-mcp-2.0",
    version: "1.0.0",
  });

  // ─── Post Tweet ──────────────────────────────────────────

  server.registerTool(
    "post_tweet",
    {
      description: "Post a tweet to X/Twitter. Supports replies and quote tweets.",
      inputSchema: { text: z.string(), replyToTweetId: z.string().optional(), quoteTweetId: z.string().optional() },
    },
    async (args) => {
      const result = await twitter.postTweet(args.text, {
        replyToTweetId: args.replyToTweetId,
        quoteTweetId: args.quoteTweetId,
      });
      return { content: [{ type: "text" as const, text: formatPostResult(result) }] };
    }
  );

  // ─── Search Tweets ───────────────────────────────────────

  server.registerTool(
    "search_tweets",
    {
      description: "Search for tweets on X/Twitter using a query string.",
      inputSchema: { query: z.string(), maxResults: z.number().optional() },
    },
    async (args) => {
      const tweets = await twitter.searchTweets(args.query, args.maxResults ?? 10);
      return { content: [{ type: "text" as const, text: formatTweetList(tweets) }] };
    }
  );

  // ─── Get Tweet ───────────────────────────────────────────

  server.registerTool(
    "get_tweet",
    {
      description: "Get a specific tweet by its ID.",
      inputSchema: { tweetId: z.string() },
    },
    async (args) => {
      const tweet = await twitter.getTweet(args.tweetId);
      return { content: [{ type: "text" as const, text: formatTweet(tweet) }] };
    }
  );

  // ─── Get My Profile ──────────────────────────────────────

  server.registerTool(
    "get_my_profile",
    {
      description: "Get the authenticated user's X/Twitter profile.",
    },
    async () => {
      const profile = await twitter.getMyProfile();
      return { content: [{ type: "text" as const, text: formatUser(profile) }] };
    }
  );

  // ─── Get User Profile ────────────────────────────────────

  server.registerTool(
    "get_user",
    {
      description: "Get a user's X/Twitter profile by username.",
      inputSchema: { username: z.string() },
    },
    async (args) => {
      const user = await twitter.getUserByUsername(args.username);
      return { content: [{ type: "text" as const, text: formatUser(user) }] };
    }
  );

  // ─── Get Home Timeline ───────────────────────────────────

  server.registerTool(
    "get_timeline",
    {
      description: "Get the authenticated user's home timeline.",
      inputSchema: { maxResults: z.number().optional() },
    },
    async (args) => {
      const tweets = await twitter.getHomeTimeline(args.maxResults ?? 20);
      return { content: [{ type: "text" as const, text: formatTweetList(tweets) }] };
    }
  );

  // ─── Like Tweet ──────────────────────────────────────────

  server.registerTool(
    "like_tweet",
    {
      description: "Like a tweet on X/Twitter.",
      inputSchema: { tweetId: z.string() },
    },
    async (args) => {
      const result = await twitter.likeTweet(args.tweetId);
      return { content: [{ type: "text" as const, text: formatActionResult("Like", result) }] };
    }
  );

  // ─── Retweet ─────────────────────────────────────────────

  server.registerTool(
    "retweet",
    {
      description: "Retweet a tweet on X/Twitter.",
      inputSchema: { tweetId: z.string() },
    },
    async (args) => {
      const result = await twitter.retweet(args.tweetId);
      return { content: [{ type: "text" as const, text: formatActionResult("Retweet", result) }] };
    }
  );

  // ─── Reply to Tweet ──────────────────────────────────────

  server.registerTool(
    "reply_to_tweet",
    {
      description: "Reply to a specific tweet on X/Twitter.",
      inputSchema: { tweetId: z.string(), text: z.string() },
    },
    async (args) => {
      const result = await twitter.replyToTweet(args.tweetId, args.text);
      return { content: [{ type: "text" as const, text: formatPostResult(result) }] };
    }
  );

  // ─── Get User Tweets ─────────────────────────────────────

  server.registerTool(
    "get_user_tweets",
    {
      description: "Get recent tweets from a specific user.",
      inputSchema: { username: z.string(), maxResults: z.number().optional() },
    },
    async (args) => {
      const tweets = await twitter.getUserTweets(args.username, args.maxResults ?? 10);
      return { content: [{ type: "text" as const, text: formatTweetList(tweets) }] };
    }
  );

  // ─── Start Server ────────────────────────────────────────

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
