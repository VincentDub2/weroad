import { z } from "zod";

export const chatModels = [
  { id: "alibaba/qwen4-max", label: "Qwen4 Max" },
  { id: "alibaba/qwen4-35b-a3b", label: "Qwen4 35B A3B" },
] as const;

export const chatModelSchema = z.enum(chatModels.map(model => model.id)).default(chatModels[0].id);
export type ChatModel = z.infer<typeof chatModelSchema>;
