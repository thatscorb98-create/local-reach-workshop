// Static asset worker for the Local Reach Workshop lead desk.
// The app is a single-page build with hash routes, so every path can be
// served by the assets binding. No secrets, no API and no data live here.
export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
