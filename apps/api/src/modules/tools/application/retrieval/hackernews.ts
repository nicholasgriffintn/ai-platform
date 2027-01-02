import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";
import z from "zod/v4";

const logger = getLogger({ prefix: "services/apps/retrieval/hackernews" });
const FRONT_PAGE_URL = "https://hn.algolia.com/api/v1/search?tags=front_page";

const frontPageSchema = z.object({
  hits: z.array(z.object({ objectID: z.string(), title: z.string(), url: z.string().nullish() })),
});

export async function retrieveHackerNewsTopStories(
  count: number,
): Promise<{ title: string; link: string }[]> {
  try {
    const response = await fetch(`${FRONT_PAGE_URL}&hitsPerPage=${count}`);

    if (!response.ok) {
      throw new Error(`Hacker News returned ${response.status}`);
    }

    const { hits } = frontPageSchema.parse(await response.json());

    return hits.map(({ objectID, title, url }) => ({
      title,
      link: url || `https://news.ycombinator.com/item?id=${objectID}`,
    }));
  } catch (error) {
    logger.error("Error retrieving HackerNews top stories", {
      error_message: getErrorMessage(error),
    });

    return [];
  }
}
