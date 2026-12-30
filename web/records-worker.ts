import { compare, execute } from "./records";
self.onmessage = async ({ data }) => {
  try {
    self.postMessage({
      results: await (data.review ? compare(data.db, data.review) : execute(data.db, data.plans, data.metrics)),
    });
  } catch (e: any) {
    self.postMessage({ error: e.message });
  }
};
