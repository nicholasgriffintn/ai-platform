import type {
  DeviceActivityNeverShareKey,
  DeviceActivityPauseChoice,
  DeviceActivitySettings,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  deviceActivityBackend,
  forgetSharedDeviceActivity,
  onDeviceActivityChanged,
  shareDeviceActivity,
} from "../infrastructure/device-activity";

const DEVICE_ACTIVITY_KEY = ["device-activity"] as const;

const settingsQueryOptions = () =>
  queryOptions({
    queryKey: [...DEVICE_ACTIVITY_KEY, "settings"],
    queryFn: deviceActivityBackend.readSettings,
  });

const statusQueryOptions = () =>
  queryOptions({
    queryKey: [...DEVICE_ACTIVITY_KEY, "status"],
    queryFn: deviceActivityBackend.readStatus,
  });

const browsersQueryOptions = () =>
  queryOptions({
    queryKey: [...DEVICE_ACTIVITY_KEY, "browsers"],
    queryFn: deviceActivityBackend.detectBrowsers,
  });

const sentQueryOptions = () =>
  queryOptions({
    queryKey: [...DEVICE_ACTIVITY_KEY, "sent"],
    queryFn: deviceActivityBackend.listSent,
  });

const permissionsQueryOptions = () =>
  queryOptions({
    queryKey: [...DEVICE_ACTIVITY_KEY, "permissions"],
    queryFn: deviceActivityBackend.readPermissions,
  });

export function useDeviceActivitySettings() {
  const queryClient = useQueryClient();
  const refreshKeys = [DEVICE_ACTIVITY_KEY];
  const settings = useQuery(settingsQueryOptions());
  const status = useQuery(statusQueryOptions());
  const browsers = useQuery(browsersQueryOptions());
  const sent = useQuery(sentQueryOptions());
  const permissions = useQuery(permissionsQueryOptions());

  useEffect(
    () =>
      onDeviceActivityChanged(
        () => void queryClient.invalidateQueries({ queryKey: DEVICE_ACTIVITY_KEY }),
      ),
    [queryClient],
  );

  const save = useMutation({
    mutationFn: async (next: DeviceActivitySettings) => {
      await deviceActivityBackend.saveSettings(next);

      if (!next.enabled && settings.data?.enabled) {
        await forgetSharedDeviceActivity();
      }
    },
    meta: { invalidates: refreshKeys, invalidateOn: "settled", awaitInvalidation: true },
  });
  const pause = useMutation({
    mutationFn: (choice: DeviceActivityPauseChoice) => deviceActivityBackend.pause(choice),
    meta: { invalidates: refreshKeys, invalidateOn: "settled", awaitInvalidation: true },
  });
  const resume = useMutation({
    mutationFn: deviceActivityBackend.resume,
    meta: { invalidates: refreshKeys, invalidateOn: "settled", awaitInvalidation: true },
  });
  const neverShare = useMutation({
    mutationFn: (key: DeviceActivityNeverShareKey) => deviceActivityBackend.neverShare(key),
    meta: { invalidates: refreshKeys, invalidateOn: "settled", awaitInvalidation: true },
  });
  const sendNow = useMutation({
    mutationFn: shareDeviceActivity,
    meta: { invalidates: refreshKeys, invalidateOn: "settled", awaitInvalidation: true },
  });
  const forget = useMutation({
    mutationFn: forgetSharedDeviceActivity,
    meta: { invalidates: refreshKeys, invalidateOn: "settled", awaitInvalidation: true },
  });

  return {
    settings: settings.data,
    status: status.data,
    browsers: browsers.data ?? [],
    sent: sent.data ?? [],
    permissions: permissions.data,
    isLoading: settings.isLoading,
    loadError: settings.error?.message,
    save,
    pause,
    resume,
    neverShare,
    sendNow,
    forget,
    openPrivacyPane: deviceActivityBackend.openPrivacyPane,
  };
}

export type DeviceActivityController = ReturnType<typeof useDeviceActivitySettings>;
