import { addInfraUsage } from "@ngriffin_uk/polychat-ai-billing";
import { timeServerPhase } from "@ngriffin_uk/polychat-utility-server/server-timing";

export interface DurableObjectBinding<TObject = unknown> {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): Pick<DurableObjectStub, "fetch"> & TObject;
}

export interface DurableObjectRefusal {
  ok: false;
  status: number;
  error: string;
}

export function refuse(status: number, error: string): DurableObjectRefusal {
  return { ok: false, status, error };
}

export function getDurableObjectStub<TObject>(
  binding: DurableObjectBinding<TObject> | undefined,
  name: string,
): (Pick<DurableObjectStub, "fetch"> & TObject) | null {
  return binding ? binding.get(binding.idFromName(name)) : null;
}

export function callDurableObject<TResult>(call: () => Promise<TResult>): Promise<TResult> {
  addInfraUsage("do_requests", 1);

  return timeServerPhase("do", call);
}
