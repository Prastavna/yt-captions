import { defineConfig } from "wxt";
import ui from "@nuxt/ui/vite";

export default defineConfig({
  modules: ["@wxt-dev/module-vue"],
  manifest: ({ browser }) => ({
    name: "YT Captions",
    description:
      "Community captions and lyrics for YouTube. Choose, submit and customize captions.",
    permissions: ["storage", "activeTab", "identity"],
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              // Replace before the AMO submission if the project gets a real
              // domain.
              id: "yt-captions@prastavna.dev",
            },
          },
        }
      : {}),
  }),
  suppressWarnings: {
    // TODO(Phase 7): declare data collection accurately once the privacy
    // policy and API integration are final.
    firefoxDataCollection: true,
  },
  vite: () => ({
    plugins: [ui()],
  }),
});
