// External door feed (docs/SECURITY_CENTRE_SPEC.md, A9 and R18 to R20).
//
// Most real back doors are outside the application. AWS CloudTrail events
// (delivered by an EventBridge rule to /webhooks/security/aws) and GitHub
// webhook events (/webhooks/security/github) are turned into EXTERNAL_* audit
// rows, which the audit chain then protects like any other security row.
//
// Privacy and secrecy: request parameters are never stored whole. An
// Elastic Beanstalk environment change carries every secret as a value, and
// IAM calls can carry policy documents. Only names, ids, ports and ranges are
// kept, field by field.
import crypto from "node:crypto";

export type FeedEvent = {
  action: string;
  entity: string;
  /** Stable id for idempotency (CloudTrail eventID, GitHub delivery id). */
  eventKey: string;
  ip: string | null;
  ua: string | null;
  summary: Record<string, unknown>;
  rule: "R18" | "R19" | "R20" | null;
  /** For R19: the event is a plain snapshot that a release window may cover. */
  releaseWindowApplies?: boolean;
  subjectKey: string;
  subjectLabel: string;
};

const s = (v: unknown, max = 200): string | null => (v === undefined || v === null || v === "" ? null : String(v).slice(0, max));
const WORLD = new Set(["0.0.0.0/0", "::/0"]);
const WATCHED_PORTS = [22, 3306];

/** Secret-shared key check for the AWS feed (EventBridge API destinations send a fixed header). */
export function feedKeyMatches(supplied: string | undefined, configured: string | undefined): boolean {
  const want = String(configured || "");
  if (want.length < 32 || !supplied) return false;
  // Hash both sides so lengths never leak and compare is constant time.
  const a = crypto.createHash("sha256").update(String(supplied)).digest();
  const b = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

export function githubSignatureValid(raw: Buffer, header: string | undefined, secret: string | undefined): boolean {
  const key = String(secret || "");
  if (key.length < 20 || !header || !header.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${crypto.createHmac("sha256", key).update(raw).digest("hex")}`);
  const got = Buffer.from(header);
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

function principalOf(identity: any): { who: string; type: string } {
  const type = s(identity?.type, 40) ?? "Unknown";
  if (type === "Root") return { who: "root user", type };
  const arn = s(identity?.arn, 200);
  const sessionIssuer = s(identity?.sessionContext?.sessionIssuer?.arn, 200);
  return { who: sessionIssuer ?? arn ?? s(identity?.principalId, 120) ?? "unknown", type };
}

/** Ingress rules that open port 22 or 3306 (or every port) to the whole internet. */
export function worldOpenings(params: any): Array<{ port: string; cidr: string }> {
  const out: Array<{ port: string; cidr: string }> = [];
  const perms = params?.ipPermissions?.items ?? params?.ipPermissions ?? [];
  const list = Array.isArray(perms) ? perms : [];
  for (const p of list) {
    const proto = String(p?.ipProtocol ?? "");
    const from = Number(p?.fromPort);
    const to = Number(p?.toPort);
    const allPorts = proto === "-1" || (!Number.isFinite(from) && !Number.isFinite(to));
    const ranges = [
      ...((p?.ipRanges?.items ?? p?.ipRanges ?? []) as any[]).map((r) => String(r?.cidrIp ?? "")),
      ...((p?.ipv6Ranges?.items ?? p?.ipv6Ranges ?? []) as any[]).map((r) => String(r?.cidrIpv6 ?? "")),
    ];
    for (const cidr of ranges) {
      if (!WORLD.has(cidr)) continue;
      for (const port of WATCHED_PORTS) {
        if (allPorts || (from <= port && port <= to)) out.push({ port: allPorts ? "all" : String(port), cidr });
      }
    }
  }
  // Newer API shape: AuthorizeSecurityGroupIngress with a single rule.
  if (params?.cidrIp && WORLD.has(String(params.cidrIp))) {
    const from = Number(params.fromPort);
    const to = Number(params.toPort);
    for (const port of WATCHED_PORTS) if (from <= port && port <= to) out.push({ port: String(port), cidr: String(params.cidrIp) });
  }
  return out;
}

const IAM_CHANGE = /^(Put|Attach|Detach|Delete)(User|Role|Group)Policy$|^(Create|Delete)Policy(Version)?$|^SetDefaultPolicyVersion$|^(Create|Update|Delete)AccessKey$|^(Create|Delete)User$|^(Create|Update|Delete)LoginProfile$|^AddUserToGroup$|^UpdateAssumeRolePolicy$|^(Create|Delete)Role$|^(Deactivate|Delete|Enable)(Virtual)?MFADevice$|^(Create|Update)SAMLProvider$|^(Create|Delete)OpenIDConnectProvider$/;
const LOGGING_OFF: Record<string, RegExp> = {
  "cloudtrail.amazonaws.com": /^(StopLogging|DeleteTrail|UpdateTrail|PutEventSelectors)$/,
  "events.amazonaws.com": /^(DeleteRule|DisableRule|RemoveTargets|DeleteApiDestination|DeleteConnection|UpdateConnection)$/,
  "guardduty.amazonaws.com": /^(DeleteDetector|UpdateDetector|DisassociateFromMasterAccount)$/,
  "config.amazonaws.com": /^(StopConfigurationRecorder|DeleteConfigurationRecorder|DeleteDeliveryChannel)$/,
  "s3.amazonaws.com": /^(PutBucketObjectLockConfiguration|DeleteBucket|PutBucketPolicy|DeleteBucketPolicy|PutBucketLifecycle(Configuration)?)$/,
};
const SNAPSHOT_CREATE = /^(CreateDBSnapshot|CreateDBClusterSnapshot|CopyDBSnapshot|CopyDBClusterSnapshot|StartExportTask|CreateSnapshot|CopySnapshot)$/;
const SNAPSHOT_SHARE = /^(ModifyDBSnapshotAttribute|ModifyDBClusterSnapshotAttribute|ModifySnapshotAttribute)$/;
const SHELL = /^(StartSession|SendSSHPublicKey|SendSerialConsoleSSHPublicKey)$/;

/**
 * One CloudTrail event, as EventBridge delivers it ({ "detail-type", detail }).
 * Returns null for events that carry no door meaning.
 */
export function classifyCloudTrail(envelope: any): FeedEvent | null {
  const d = envelope?.detail;
  if (!d || typeof d !== "object") return null;
  const source = String(d.eventSource ?? "");
  const name = String(d.eventName ?? "");
  const eventKey = s(d.eventID, 80) ?? s(envelope?.id, 80);
  if (!source || !name || !eventKey) return null;
  const account = s(d.recipientAccountId ?? envelope?.account, 20) ?? "unknown";
  const { who, type } = principalOf(d.userIdentity);
  const params = d.requestParameters ?? {};
  const failed = Boolean(d.errorCode);
  const base = {
    entity: `aws:${account}`,
    eventKey: `aws:${eventKey}`,
    ip: s(d.sourceIPAddress, 64),
    ua: s(d.userAgent, 255),
    subjectKey: `aws:${account}`,
    subjectLabel: `AWS account ${account}`,
  };
  const summary = (extra: Record<string, unknown>) => ({
    event: name,
    service: source.replace(".amazonaws.com", ""),
    region: s(d.awsRegion, 30),
    by: who,
    byType: type,
    at: s(d.eventTime, 40),
    failed: failed ? s(d.errorCode, 80) : undefined,
    ...extra,
  });

  // Sign-ins to the console (root or anyone).
  if (source === "signin.amazonaws.com" && name === "ConsoleLogin") {
    const result = s(d.responseElements?.ConsoleLogin, 20);
    return {
      ...base,
      action: type === "Root" ? "EXTERNAL_AWS_ROOT_SIGNIN" : "EXTERNAL_AWS_CONSOLE_SIGNIN",
      summary: summary({ result, mfa: s(d.additionalEventData?.MFAUsed, 10) }),
      rule: "R18",
    };
  }
  // Root doing anything at all is a door event.
  if (type === "Root" && !failed) {
    return { ...base, action: "EXTERNAL_AWS_ROOT_ACTIVITY", summary: summary({}), rule: "R18" };
  }
  if (source === "iam.amazonaws.com" && IAM_CHANGE.test(name)) {
    return {
      ...base,
      action: "EXTERNAL_AWS_IAM_CHANGE",
      summary: summary({
        user: s(params.userName, 120),
        role: s(params.roleName, 120),
        group: s(params.groupName, 120),
        policy: s(params.policyArn ?? params.policyName, 200),
      }),
      rule: failed ? null : "R18",
    };
  }
  if (LOGGING_OFF[source]?.test(name)) {
    return {
      ...base,
      action: "EXTERNAL_AWS_MONITORING_CHANGE",
      summary: summary({ target: s(params.name ?? params.trailName ?? params.bucketName ?? params.detectorId ?? params.rule, 200) }),
      rule: failed ? null : "R18",
    };
  }
  if (source === "ec2.amazonaws.com" && /^(AuthorizeSecurityGroupIngress|ModifySecurityGroupRules)$/.test(name)) {
    const opened = worldOpenings(params);
    return {
      ...base,
      action: opened.length ? "EXTERNAL_AWS_PORT_OPENED" : "EXTERNAL_AWS_NETWORK_CHANGE",
      summary: summary({ group: s(params.groupId, 40), opened: opened.length ? opened : undefined }),
      rule: opened.length && !failed ? "R18" : null,
    };
  }
  if (SNAPSHOT_SHARE.test(name) && /rds|ec2/.test(source)) {
    const add = params.valuesToAdd ?? params.createVolumePermission?.add?.items ?? [];
    const sharedWith = (Array.isArray(add) ? add : []).map((v: any) => s(v?.userId ?? v?.group ?? v, 20)).filter(Boolean);
    if (!sharedWith.length) return null;
    return {
      ...base,
      action: "EXTERNAL_AWS_DATA_SHARED",
      summary: summary({ snapshot: s(params.dBSnapshotIdentifier ?? params.dBClusterSnapshotIdentifier ?? params.snapshotId, 200), sharedWith }),
      rule: failed ? null : "R19",
    };
  }
  if (SNAPSHOT_CREATE.test(name) && /rds|ec2/.test(source)) {
    return {
      ...base,
      action: "EXTERNAL_AWS_DATA_COPY",
      summary: summary({
        snapshot: s(params.dBSnapshotIdentifier ?? params.dBClusterSnapshotIdentifier ?? params.targetDBSnapshotIdentifier ?? params.exportTaskIdentifier ?? params.description, 200),
        source: s(params.dBInstanceIdentifier ?? params.dBClusterIdentifier ?? params.sourceDBSnapshotIdentifier ?? params.volumeId, 200),
      }),
      rule: failed ? null : "R19",
      releaseWindowApplies: true,
    };
  }
  if (source === "elasticbeanstalk.amazonaws.com" && /^(UpdateEnvironment|UpdateConfigurationTemplate|CreateConfigurationTemplate)$/.test(name)) {
    const settings = [...(params.optionSettings ?? []), ...(params.optionsToRemove ?? [])] as any[];
    // Names only. The values are the secrets.
    const envNames = settings
      .filter((o) => String(o?.namespace ?? "") === "aws:elasticbeanstalk:application:environment")
      .map((o) => s(o?.optionName, 80))
      .filter(Boolean);
    const otherCount = settings.length - envNames.length;
    if (!envNames.length && !settings.length && !params.versionLabel) return null;
    return {
      ...base,
      action: envNames.length ? "EXTERNAL_AWS_ENV_CHANGE" : "EXTERNAL_AWS_DEPLOY_CHANGE",
      summary: summary({
        environment: s(params.environmentName ?? params.environmentId, 120),
        variables: envNames.length ? [...new Set(envNames)].slice(0, 40) : undefined,
        otherSettings: otherCount || undefined,
        version: s(params.versionLabel, 120),
      }),
      rule: envNames.length && !failed ? "R20" : null,
    };
  }
  if (SHELL.test(name) && /ssm|ec2-instance-connect/.test(source)) {
    return {
      ...base,
      action: "EXTERNAL_AWS_SHELL_ACCESS",
      summary: summary({ target: s(params.target ?? params.instanceId, 60) }),
      rule: null,
    };
  }
  return null;
}

/**
 * One GitHub webhook delivery. Only access-shaping events are kept: who can
 * push, which keys can deploy, which protections guard main.
 */
export function classifyGitHub(eventName: string, deliveryId: string, payload: any): FeedEvent | null {
  if (!eventName || !deliveryId || !payload || typeof payload !== "object") return null;
  const action = String(payload.action ?? "");
  const repo = s(payload.repository?.full_name, 200);
  const org = s(payload.organization?.login, 100);
  const scope = repo ?? org ?? "github";
  const base = {
    entity: `github:${scope}`,
    eventKey: `github:${s(deliveryId, 80)}`,
    ip: null,
    ua: null,
    subjectKey: `github:${org ?? repo ?? "github"}`,
    subjectLabel: `GitHub ${org ?? repo ?? ""}`.trim(),
  };
  const summary = (extra: Record<string, unknown>) => ({ event: eventName, change: action || undefined, by: s(payload.sender?.login, 100), repo, org, ...extra });
  const access = (what: Record<string, unknown>): FeedEvent => ({ ...base, action: "EXTERNAL_GITHUB_ACCESS_CHANGE", summary: summary(what), rule: "R18" });

  switch (eventName) {
    case "ping":
      return { ...base, action: "EXTERNAL_GITHUB_FEED_CONNECTED", summary: summary({ hook: s(payload.hook_id, 30) }), rule: null };
    case "deploy_key":
      return access({ key: s(payload.key?.title, 120), readOnly: payload.key?.read_only ?? undefined });
    case "member":
      return access({ member: s(payload.member?.login, 100), permission: s(payload.changes?.permission?.to ?? payload.changes?.role_name?.to, 40) });
    case "organization":
      if (!/member_added|member_removed|member_invited/.test(action)) return null;
      return access({ member: s(payload.membership?.user?.login ?? payload.invitation?.login, 100), role: s(payload.membership?.role, 40) });
    case "branch_protection_rule":
    case "repository_ruleset":
      if (action === "created") return null;
      return access({ rule: s(payload.rule?.name ?? payload.repository_ruleset?.name, 120) });
    case "repository":
      if (!/publicized|privatized|deleted|transferred|renamed/.test(action)) return null;
      return access({});
    case "meta":
      // The webhook feeding this was deleted.
      return access({ hook: s(payload.hook_id, 30) });
    case "security_and_analysis":
      return access({ settings: Object.keys(payload.changes?.from?.security_and_analysis ?? {}).slice(0, 10) });
    case "github_app_authorization":
    case "installation":
      if (!/created|new_permissions_accepted|revoked|deleted/.test(action)) return null;
      return access({ app: s(payload.installation?.app_slug, 100) });
    default:
      return null;
  }
}
