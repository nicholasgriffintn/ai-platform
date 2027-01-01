import type {
  GeneratedPetImage,
  GeneratedPetPoses,
  PetOrigin,
  UserPet,
  UserPetsPage,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi, requestApiBlob } from "./openapi-client.js";

export function fetchUserPets(after?: string): Promise<UserPetsPage> {
  return requestApi("get", "/pets", { query: { after } });
}

export function fetchUserPet(petId: string): Promise<UserPet> {
  return requestApi("get", "/pets/{pet_id}", { path: { pet_id: petId } });
}

export interface CreateUserPetInput {
  name: string;
  description?: string;
  prompt?: string;
  origin: PetOrigin;
  layoutId: string;
  sheet: Blob;
  filename: string;
}

export function createUserPet(input: CreateUserPetInput): Promise<UserPet> {
  const formData = new FormData();

  formData.append("name", input.name);
  formData.append("origin", input.origin);
  formData.append("layout_id", input.layoutId);
  formData.append("sheet", input.sheet, input.filename);

  if (input.description) {
    formData.append("description", input.description);
  }

  if (input.prompt) {
    formData.append("prompt", input.prompt);
  }

  return requestApi("post", "/pets", { body: formData });
}

export function importUserPet(url: string): Promise<UserPet> {
  return requestApi("post", "/pets/import", { body: { url } });
}

export function fetchUserPetSheet(petId: string): Promise<Blob> {
  return requestApiBlob("/pets/{pet_id}/sheet", { path: { pet_id: petId } });
}

export async function deleteUserPet(petId: string): Promise<void> {
  await requestApi("delete", "/pets/{pet_id}", { path: { pet_id: petId } });
}

export function generatePetImage(prompt: string, name: string): Promise<GeneratedPetImage> {
  return requestApi("post", "/pets/generate", { body: { name, prompt } });
}

export function generatePetPoses(prompt: string, seed: number): Promise<GeneratedPetPoses> {
  return requestApi("post", "/pets/poses", { body: { prompt, seed } });
}
