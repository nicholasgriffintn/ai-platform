import { teammateContext } from "~/infrastructure/database/schema";
import { requiredColumn } from "~/infrastructure/database/sql";

export const computerColumns = {
  context_id: teammateContext.id,
  id: requiredColumn(teammateContext.computer_id),
  provider: requiredColumn(teammateContext.computer_provider),
  provider_handle: teammateContext.computer_provider_handle,
  checkpoint_reference: teammateContext.computer_checkpoint_reference,
  status: requiredColumn(teammateContext.computer_status),
  lease_kind: teammateContext.computer_lease_kind,
  lease_owner_id: teammateContext.computer_lease_owner_id,
  lease_expires_at: teammateContext.computer_lease_expires_at,
  lease_fence: requiredColumn(teammateContext.computer_lease_fence),
  last_error: teammateContext.computer_last_error,
  created_at: requiredColumn(teammateContext.computer_created_at),
  updated_at: teammateContext.computer_updated_at,
};
