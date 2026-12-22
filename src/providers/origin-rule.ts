const RULE_ID = 1;

/**
 * Removes the `Origin` header from this extension's requests to the configured model server.
 *
 * Ollama and Hermes refuse requests that carry an origin they were not told about, to stop web
 * pages from using them. They would otherwise need OLLAMA_ORIGINS or API_SERVER_CORS_ORIGINS set
 * by hand. The rule matches one server and only requests made by the extension itself, so web
 * pages stay blocked.
 */
export async function allowModelServer(baseUrl: string): Promise<void> {
  const { origin } = new URL(baseUrl);
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_ID],
    addRules: [
      {
        id: RULE_ID,
        condition: {
          urlFilter: `|${origin}/`,
          initiatorDomains: [chrome.runtime.id],
          resourceTypes: ['xmlhttprequest' as chrome.declarativeNetRequest.ResourceType],
        },
        action: {
          type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
          requestHeaders: [
            {
              header: 'origin',
              operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation,
            },
          ],
        },
      },
    ],
  });
}
