import { createCmssyPage } from "@cmssy/next/server";
import { notFound } from "next/navigation";
import { cmssy } from "@/cmssy.config";
import { blocks } from "@/cmssy/blocks";
import { Demo } from "@/blocks/site";
export const dynamic = "force-dynamic";
async function Sample({ params }: { params: Promise<{ path?: string[] }> }) {
  if ((await params).path?.length) notFound();
  return <Demo />;
}
const Page = cmssy ? createCmssyPage(cmssy, blocks) : Sample;
export default Page;
