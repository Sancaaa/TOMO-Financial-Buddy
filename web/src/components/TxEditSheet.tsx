import { Sheet } from "./Sheet";
import { TxEditForm } from "./TxEditForm";
import type { Transaction } from "../lib/types";

// The edit form as a bottom sheet: mobile and tablet, and the toast's "Ubah". On a wide screen
// Riwayat shows the same TxEditForm in its right panel instead.
export function TxEditSheet({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  return (
    <Sheet title="Ubah transaksi" onClose={onClose}>
      <TxEditForm key={tx.id} tx={tx} onDone={onClose} />
    </Sheet>
  );
}
