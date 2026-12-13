import { FaqChat } from "@/components/faq-chat";
import { Catalog } from "./catalog/catalog";

export default function Home() {
  return <Catalog chat={<FaqChat />} />;
}
