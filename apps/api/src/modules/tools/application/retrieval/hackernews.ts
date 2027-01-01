import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { IEnv, IUser } from "~/types";

const logger = getLogger({ prefix: "services/apps/retrieval/hackernews" });

export async function retrieveHackerNewsTopStories({
  count,
  env,
  user: _user,
}: {
  count: number;
  env: IEnv;
  user?: IUser;
}) {
  try {
    if (!env.ACCOUNT_ID) {
      throw new AssistantError("Cloudflare Account ID not configured", ErrorType.PARAMS_ERROR);
    }

    if (!env.BROWSER_RENDERING_API_KEY) {
      throw new AssistantError("Browser Rendering API Key not configured", ErrorType.PARAMS_ERROR);
    }

    const baseUrl = "https://news.ycombinator.com";

    const apiUrl = `https://api.cloudflare.com/client/v4/accounts/${env.ACCOUNT_ID}/browser-rendering/scrape`;

    const requestBody = {
      url: baseUrl,
      elements: [
        {
          selector: ".athing",
        },
      ],
    };

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.BROWSER_RENDERING_API_KEY}`,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorText = await response.text();

      throw new AssistantError(
        `Error retrieving HackerNews stories: ${errorText}`,
        ErrorType.PROVIDER_ERROR,
      );
    }

    const responseJson = (await response.json()) as {
      status: boolean;
      result?: {
        results: {
          attributes: { name: string; value: string }[];
          height: number;
          html: string;
          left: number;
          text: string;
          top: number;
          width: number;
        }[];
        selector: string;
      }[];
    };

    if (!responseJson?.result?.[0]?.results || responseJson.result[0].results.length === 0) {
      throw new AssistantError(
        "Error retrieving HackerNews stories: No results found",
        ErrorType.PROVIDER_ERROR,
      );
    }

    const stories: { title: string; link: string }[] = [];
    const storyElements = responseJson.result[0].results;

    const itemsToProcess = storyElements.slice(0, count);

    for (const result of itemsToProcess) {
      const html = result.html;
      const titleLinkMatch = html.match(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/);

      if (titleLinkMatch && titleLinkMatch.length >= 3) {
        const link = titleLinkMatch[1];
        const title = titleLinkMatch[2].trim();

        const fullLink = link.startsWith("http")
          ? link
          : link.startsWith("/")
            ? `${baseUrl}${link}`
            : `${baseUrl}/${link}`;

        stories.push({ title, link: fullLink });
      }
    }

    return stories;
  } catch (error) {
    logger.error("Error retrieving HackerNews top stories", {
      error_message: error instanceof Error ? error.message : "Unknown error",
    });

    return [];
  }
}
