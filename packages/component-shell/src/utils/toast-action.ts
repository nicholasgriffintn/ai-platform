import { toast } from "sonner";

export async function toastOnSuccess<T>(
  success: string | ((result: T) => string),
  mutation: Promise<T>,
): Promise<T | undefined> {
  let result: T;

  try {
    result = await mutation;
  } catch {
    return undefined;
  }

  toast.success(typeof success === "string" ? success : success(result));

  return result;
}
