import { createRouter, createWebHashHistory } from "vue-router";
import Browse from "./pages/Browse.vue";
import Settings from "./pages/Settings.vue";
import Submit from "./pages/Submit.vue";
import Submissions from "./pages/Submissions.vue";

const router = createRouter({
  // Hash history keeps extension pages working on reload (a path-style route
  // would 404 inside chrome-extension://<id>/popup.html).
  history: createWebHashHistory(),
  routes: [
    { path: "/", redirect: "/submit" },
    { path: "/submit", name: "submit", component: Submit },
    { path: "/browse", name: "browse", component: Browse },
    { path: "/submissions", name: "submissions", component: Submissions },
    { path: "/settings", name: "settings", component: Settings },
  ],
});

export default router;
