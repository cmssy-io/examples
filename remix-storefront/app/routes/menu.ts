import type { Route } from "./+types/menu";

export async function loader({ request }: Route.LoaderArgs) {
  const { menuPreview } = await import("../cmssy/load-mega");
  return menuPreview(request);
}
