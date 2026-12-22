import { browser } from 'wxt/browser';

import { buildElementPickedMessage } from '@/lib/element.ts';
import { PickResponseSchema } from '@/lib/messages.ts';
import { startManagedPicker } from '@/lib/picker.ts';

export default defineUnlistedScript(() => {
  startManagedPicker(window, {
    onPick: async (target) => {
      // Measured now, after the overlay is gone, not at click time.
      const built = buildElementPickedMessage(target, window);
      if (!built.ok) {
        return built.error;
      }

      let reply: unknown;
      try {
        reply = await browser.runtime.sendMessage(built.message);
      } catch {
        return 'Could not reach Bug Reporter. Reload the page and try again.';
      }

      const response = PickResponseSchema.safeParse(reply);
      if (!response.success) {
        return 'Bug Reporter sent an unexpected reply.';
      }

      return response.data.ok
        ? 'Screenshot captured. The report opened in a new tab.'
        : response.data.error;
    },
  });
});
