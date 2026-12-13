import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

const docs = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/docs" }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    order: z.number().optional().default(0),
    ogImage: z.string().optional(),
    // Harbor can add FAQPage JSON-LD by listing questions here.
    // The docs layout emits schema automatically when this array is present.
    faq: z
      .array(
        z.object({
          question: z.string(),
          answer: z.string(),
        }),
      )
      .optional(),
    // Or name an H2 section of the page, such as "Quick answers": every H3
    // question under it, with its visible answer as plain text, becomes
    // FAQPage JSON-LD. The page text is then the only copy to keep up to date.
    faqSection: z.string().optional(),
  }),
});

export const collections = { docs };
