import { fetchProviderJson } from "../../../fetch.js";
import type { DuckDuckGoSearchResult, SearchResult } from "../../../types/index.js";
import { BaseSearchProvider } from "../base.js";

const stripHtml = (value?: string) => value?.replace(/[<>]/g, "").trim() ?? "";

export class DuckDuckGoProvider extends BaseSearchProvider {
  protected async search(query: string): Promise<SearchResult> {
    const url = new URL("https://api.duckduckgo.com/");

    url.searchParams.set("q", query);
    url.searchParams.set("format", "json");
    url.searchParams.set("no_html", "1");
    url.searchParams.set("no_redirect", "1");

    const raw = await fetchProviderJson<Record<string, any>>("duckduckgo", url.toString(), {
      method: "GET",
    });

    const results: DuckDuckGoSearchResult["results"] = [];

    const addResult = (item: {
      Text?: string;
      FirstURL?: string;
      Icon?: { URL?: string };
      Result?: string;
      Name?: string;
    }) => {
      const text = stripHtml(item.Text || item.Result || "");
      const title = stripHtml(item.Name || text || query);
      const urlValue =
        item.FirstURL ||
        raw.AbstractURL ||
        raw.Redirect ||
        `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;

      if (!text && !title && !urlValue) {
        return;
      }

      results.push({
        title: title || text || query,
        url: urlValue,
        content: text || title,
        excerpts: text ? [text] : [],
        icon: item.Icon?.URL,
      });
    };

    if (raw.AbstractText || raw.Abstract) {
      results.push({
        title: raw.Heading || stripHtml(raw.AbstractSource) || query,
        url: raw.AbstractURL || raw.Redirect || "",
        content: stripHtml(raw.AbstractText || raw.Abstract),
        excerpts: [stripHtml(raw.AbstractText || raw.Abstract)].filter((value) => value.length > 0),
      });
    }

    if (Array.isArray(raw.Results)) {
      for (const result of raw.Results) {
        addResult(result);
      }
    }

    if (Array.isArray(raw.RelatedTopics)) {
      for (const topic of raw.RelatedTopics) {
        if (Array.isArray(topic.Topics)) {
          for (const nestedTopic of topic.Topics) {
            addResult({ ...nestedTopic, Name: topic.Name });
          }
        } else {
          addResult(topic);
        }
      }
    }

    const answer = stripHtml(raw.Answer || raw.AbstractText || raw.Definition);

    if (results.length === 0 && answer) {
      results.push({
        title: raw.Heading || query,
        url:
          raw.AbstractURL ||
          raw.Redirect ||
          `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
        content: answer,
        excerpts: [answer],
      });
    }

    if (results.length === 0) {
      results.push({
        title: raw.Heading || query,
        url:
          raw.AbstractURL ||
          raw.Redirect ||
          `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
        content: query,
        excerpts: [query],
      });
    }

    const normalized: DuckDuckGoSearchResult = {
      results,
      answer: answer || undefined,
      raw,
    };

    return normalized;
  }
}
