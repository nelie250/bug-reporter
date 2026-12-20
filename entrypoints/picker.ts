import { startManagedPicker } from '@/lib/picker.ts';

export default defineUnlistedScript(() => {
  startManagedPicker(window);
});
