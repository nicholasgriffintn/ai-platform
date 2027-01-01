import {
  createUserPet,
  type CreateUserPetInput,
  deleteUserPet,
  fetchUserPet,
  fetchUserPets,
  generatePetImage,
  generatePetPoses,
  importUserPet,
} from "@ngriffin_uk/polychat-library-client";
import {
  DEFAULT_PET_PRESET_SLUG,
  EMPTY_PET_MODEL_OVERRIDES,
  nextPageCursor,
  parsePetModelOverrides,
  resolvePetForModel,
  resolvePetSelectionForModel,
  type GeneratedPetImage,
  type GeneratedPetPoses,
  type ModelConfigItem,
  type PetConversationState,
  type ResolvedPet,
  type UserPet,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { useAuthStatus } from "../hooks/useAuth.js";

export const PET_QUERY_KEYS = {
  all: ["user-pets"],
  page: (after: string | undefined) => ["user-pets", "page", after ?? "first"] as const,
  detail: (petId: string) => ["user-pets", "detail", petId] as const,
} as const;

export const petsQueryOptions = (after?: string) =>
  queryOptions({
    queryKey: PET_QUERY_KEYS.page(after),
    queryFn: () => fetchUserPets(after),
    staleTime: 1000 * 60 * 5,
  });

export function usePets(after?: string) {
  const queryClient = useQueryClient();
  const { isAuthenticated, refreshAuthStatus } = useAuthStatus();

  const { data, isLoading } = useQuery({ ...petsQueryOptions(after), enabled: isAuthenticated });

  const createMutation = useMutation<UserPet, Error, CreateUserPetInput>({
    mutationFn: createUserPet,
    onSuccess: (pet) => {
      queryClient.setQueryData(PET_QUERY_KEYS.detail(pet.id), pet);
    },
    meta: { invalidates: [PET_QUERY_KEYS.all] },
  });

  const deleteMutation = useMutation<void, Error, string>({
    mutationFn: deleteUserPet,
    onSuccess: async (_, petId) => {
      queryClient.removeQueries({ queryKey: PET_QUERY_KEYS.detail(petId) });
      await refreshAuthStatus();
    },
    meta: { invalidates: [PET_QUERY_KEYS.all], awaitInvalidation: true },
  });

  const generateMutation = useMutation<GeneratedPetImage, Error, { prompt: string; name: string }>({
    mutationFn: ({ prompt, name }) => generatePetImage(prompt, name),
  });

  const importMutation = useMutation<UserPet, Error, string>({
    mutationFn: importUserPet,
    onSuccess: (pet) => {
      queryClient.setQueryData(PET_QUERY_KEYS.detail(pet.id), pet);
    },
    meta: { invalidates: [PET_QUERY_KEYS.all] },
  });

  const posesMutation = useMutation<GeneratedPetPoses, Error, { prompt: string; seed: number }>({
    mutationFn: ({ prompt, seed }) => generatePetPoses(prompt, seed),
  });

  return {
    pets: data?.data ?? [],
    nextPetsCursor: data ? nextPageCursor(data) : undefined,
    isLoadingPets: isLoading,
    createPet: createMutation.mutateAsync,
    isCreatingPet: createMutation.isPending,
    deletePet: deleteMutation.mutateAsync,
    isDeletingPet: deleteMutation.isPending,
    generatePet: generateMutation.mutateAsync,
    generatePetPoses: posesMutation.mutateAsync,
    importPet: importMutation.mutateAsync,
    isImportingPet: importMutation.isPending,
    isGeneratingPoses: posesMutation.isPending,
    isGeneratingPet: generateMutation.isPending,
  };
}

export const petQueryOptions = (petId: string | undefined) =>
  queryOptions({
    queryKey: PET_QUERY_KEYS.detail(petId ?? ""),
    queryFn: () => fetchUserPet(petId ?? ""),
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

export function usePet(petId: string | undefined, enabled = true) {
  return useQuery({ ...petQueryOptions(petId), enabled: enabled && Boolean(petId) });
}

export interface ActivePet extends ResolvedPet {
  isReady: boolean;
}

export function useActivePet(
  model?: Pick<ModelConfigItem, "family" | "provider">,
  modelReady = true,
  conversationState?: PetConversationState,
): ActivePet {
  const { isAuthenticated, isLoading: isAuthLoading, userSettings } = useAuthStatus();
  const { pets, isLoadingPets } = usePets();

  const selection = isAuthenticated
    ? {
        pet_source: userSettings?.pet_source ?? "preset",
        pet_id: userSettings?.pet_id ?? DEFAULT_PET_PRESET_SLUG,
      }
    : { pet_source: "preset" as const, pet_id: DEFAULT_PET_PRESET_SLUG };
  const overrides = isAuthenticated
    ? parsePetModelOverrides(userSettings?.pet_model_overrides ?? EMPTY_PET_MODEL_OVERRIDES)
    : EMPTY_PET_MODEL_OVERRIDES;
  const effectiveConversationState = isAuthenticated ? conversationState : undefined;
  const modelSelection = resolvePetSelectionForModel(
    selection,
    overrides,
    model,
    effectiveConversationState,
  );
  const listedCustomPet =
    modelSelection.pet_source === "custom"
      ? pets.find((pet) => pet.id === modelSelection.pet_id)
      : undefined;
  const needsCustomPet = modelSelection.pet_source === "custom" && !listedCustomPet;
  const { data: fetchedCustomPet, isLoading: isLoadingCustomPet } = usePet(
    modelSelection.pet_id,
    isAuthenticated && needsCustomPet && !isLoadingPets,
  );
  const listedDefaultPet =
    selection.pet_source === "custom" ? pets.find((pet) => pet.id === selection.pet_id) : undefined;
  const needsDefaultPet =
    !effectiveConversationState &&
    selection.pet_source === "custom" &&
    selection.pet_id !== modelSelection.pet_id &&
    !listedDefaultPet;
  const { data: fetchedDefaultPet, isLoading: isLoadingDefaultPet } = usePet(
    selection.pet_id,
    isAuthenticated && needsDefaultPet && !isLoadingPets,
  );
  const customPets = [pets, fetchedCustomPet, fetchedDefaultPet]
    .flat()
    .filter((pet): pet is UserPet => Boolean(pet));
  const resolved = resolvePetForModel(
    selection,
    overrides,
    model,
    effectiveConversationState,
    customPets,
  );

  const isSelectionReady =
    !isAuthLoading &&
    (!isAuthenticated ||
      (!isLoadingPets &&
        (!needsCustomPet || !isLoadingCustomPet) &&
        (!needsDefaultPet || !isLoadingDefaultPet))) &&
    modelReady;

  return {
    ...resolved,
    isReady: isSelectionReady,
  };
}
