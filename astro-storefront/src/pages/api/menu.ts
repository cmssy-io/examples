import type { APIRoute } from "astro";
import { menuPreview } from "../../cmssy/load-mega";

export const prerender = false;
export const GET: APIRoute = ({ request }) => menuPreview(request);
