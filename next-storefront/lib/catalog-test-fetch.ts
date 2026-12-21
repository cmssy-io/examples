import type { FetchLike } from "@cmssy/core";

// Exercise SDK serialization and preview scoping with a local delivery fixture.
export function catalogFetch(
  respond: (query: string, variables: Record<string, unknown>) => unknown,
): FetchLike {
  return async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    const data = query.includes("siteConfig(")
      ? {
          public: {
            siteConfig: { workspaceId: "workspace", defaultLanguage: "en" },
          },
        }
      : await respond(query, variables);
    return Response.json({ data });
  };
}
