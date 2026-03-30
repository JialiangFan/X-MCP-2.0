import { z } from "zod";

// --- OAuth 2.0 Config ---

export const OAuth2ConfigSchema = z.object({
  clientId: z.string().min(1, "CLIENT_ID is required"),
  clientSecret: z.string().min(1, "CLIENT_SECRET is required"),
  accessToken: z.string().min(1, "ACCESS_TOKEN is required"),
  refreshToken: z.string().optional(),
});

export type OAuth2Config = z.infer<typeof OAuth2ConfigSchema>;

// --- Token Storage ---

export interface TokenData {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number; // unix timestamp ms
}

// --- Tool Argument Schemas ---

export const PostTweetArgsSchema = z.object({
  text: z.string().min(1).max(280, "Tweet must be 280 characters or less"),
  replyToTweetId: z.string().optional(),
  quoteTweetId: z.string().optional(),
});

export const SearchTweetsArgsSchema = z.object({
  query: z.string().min(1),
  maxResults: z.number().min(10).max(100).default(10),
});

export const GetTweetArgsSchema = z.object({
  tweetId: z.string().min(1),
});

export const GetUserArgsSchema = z.object({
  username: z.string().min(1),
});

export const LikeTweetArgsSchema = z.object({
  tweetId: z.string().min(1),
});

export const RetweetArgsSchema = z.object({
  tweetId: z.string().min(1),
});

export const GetTimelineArgsSchema = z.object({
  maxResults: z.number().min(1).max(100).default(20),
});

export const ReplyTweetArgsSchema = z.object({
  tweetId: z.string().min(1),
  text: z.string().min(1).max(280),
});

export const GetUserTweetsArgsSchema = z.object({
  username: z.string().min(1),
  maxResults: z.number().min(5).max(100).default(10),
});

// --- Error Types ---

export class TwitterApiError extends Error {
  constructor(
    message: string,
    public statusCode?: number,
    public data?: unknown
  ) {
    super(message);
    this.name = "TwitterApiError";
  }
}
