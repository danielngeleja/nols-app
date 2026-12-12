# Partners native delivery

The existing checkout now includes request deadlines, connection feedback, rendering recovery, font failure recovery, paginated tour cases, protected in-app evidence previews, native support requests and operator device notification registration.

## Push delivery configuration

- Set `EXPO_PUBLIC_PARTNERS_EAS_PROJECT_ID` to the EAS project for **com.nolsaf.partners**. The dynamic app config puts it in `extra.eas.projectId`. Do not substitute the traveller app project.
- Android: set `PARTNERS_GOOGLE_SERVICES_FILE` to the matching Firebase Android configuration file and provision the matching FCM credentials in EAS. The file must belong to the Partners application ID.
- iOS: provision APNs credentials for **com.nolsaf.partners** using that same Partners project.
- API: configure `EXPO_PUSH_ACCESS_TOKEN`, enable the mobile push worker, and apply the existing push-device/delivery/cursor database migrations.
- Rebuild the native application after the notification plugin, permissions or orientation configuration changes. Metro reload alone cannot add native modules.

The installed app remains usable if the notification native module or delivery configuration is missing. Account → Device notifications reports that state. Permissions are requested only when the operator taps Enable notifications. Sign-out deactivates the registered device; the worker also checks session validity and the operator inbox scope before delivery.

## Verification still requiring a configured device

Test permission denial/re-enable, cold-start and background notification taps, app lock before opening a protected target, and expired sessions. Verify the same booking/case/claim reference on app and web. Interrupt an evidence upload and a case save, reconnect and inspect the shared history before retrying. Test tablet/landscape, large system text and the keyboard on support and cost forms. Automated checks use mocked database/provider calls and do not perform live refunds, payouts or send real support messages.
