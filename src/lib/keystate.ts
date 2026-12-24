/** Saved-state helpers shared by the lock and settings screens. */
import { ref } from './reactive'
import { hasStoredKey } from './store'

const hasKey = ref(false)

export const hasKeyRef = hasKey

export async function loadKeyState() {
  hasKey.value = await hasStoredKey()
}
