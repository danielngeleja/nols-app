import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { classifyCloudTrail, classifyGitHub, feedKeyMatches, githubSignatureValid, worldOpenings } from "./externalFeed.js";

const trail = (detail: Record<string, unknown>) => ({
  "detail-type": "AWS API Call via CloudTrail",
  account: "123456789012",
  detail: {
    eventID: "e-1",
    eventTime: "2026-12-19T10:00:00Z",
    awsRegion: "eu-north-1",
    sourceIPAddress: "198.51.100.7",
    userAgent: "aws-cli/2",
    recipientAccountId: "123456789012",
    userIdentity: { type: "IAMUser", arn: "arn:aws:iam::123456789012:user/daniel" },
    ...detail,
  },
});

describe("classifyCloudTrail", () => {
  it("root console sign-in is R18", () => {
    const ev = classifyCloudTrail({
      "detail-type": "AWS Console Sign In via CloudTrail",
      detail: { eventID: "s-1", eventSource: "signin.amazonaws.com", eventName: "ConsoleLogin", userIdentity: { type: "Root" }, responseElements: { ConsoleLogin: "Success" }, recipientAccountId: "1" },
    });
    expect(ev?.action).toBe("EXTERNAL_AWS_ROOT_SIGNIN");
    expect(ev?.rule).toBe("R18");
    expect(ev?.summary.by).toBe("root user");
  });

  it("IAM policy change is R18, but not when the call failed", () => {
    expect(classifyCloudTrail(trail({ eventSource: "iam.amazonaws.com", eventName: "AttachRolePolicy", requestParameters: { roleName: "eb-ec2", policyArn: "arn:aws:iam::aws:policy/AdministratorAccess" } }))?.rule).toBe("R18");
    expect(classifyCloudTrail(trail({ eventSource: "iam.amazonaws.com", eventName: "AttachRolePolicy", errorCode: "AccessDenied" }))?.rule).toBeNull();
    expect(classifyCloudTrail(trail({ eventSource: "iam.amazonaws.com", eventName: "GetRole" }))).toBeNull();
  });

  it("only world-open 22 or 3306 is R18", () => {
    const open = (cidrIp: string, fromPort: number, toPort: number) =>
      classifyCloudTrail(trail({ eventSource: "ec2.amazonaws.com", eventName: "AuthorizeSecurityGroupIngress", requestParameters: { groupId: "sg-1", ipPermissions: { items: [{ ipProtocol: "tcp", fromPort, toPort, ipRanges: { items: [{ cidrIp }] } }] } } }));
    expect(open("0.0.0.0/0", 22, 22)?.rule).toBe("R18");
    expect(open("0.0.0.0/0", 3000, 3400)?.action).toBe("EXTERNAL_AWS_PORT_OPENED");
    expect(open("0.0.0.0/0", 443, 443)?.rule).toBeNull();
    expect(open("154.74.192.106/32", 22, 22)?.rule).toBeNull();
    expect(worldOpenings({ ipPermissions: { items: [{ ipProtocol: "-1", ipv6Ranges: { items: [{ cidrIpv6: "::/0" }] } }] } })).toEqual([
      { port: "all", cidr: "::/0" },
      { port: "all", cidr: "::/0" },
    ]);
  });

  it("snapshots are R19 and may be covered by a release window; sharing never is", () => {
    const copy = classifyCloudTrail(trail({ eventSource: "rds.amazonaws.com", eventName: "CreateDBSnapshot", requestParameters: { dBSnapshotIdentifier: "pre-release", dBInstanceIdentifier: "prod" } }));
    expect(copy?.rule).toBe("R19");
    expect(copy?.releaseWindowApplies).toBe(true);
    const share = classifyCloudTrail(trail({ eventSource: "rds.amazonaws.com", eventName: "ModifyDBSnapshotAttribute", requestParameters: { dBSnapshotIdentifier: "pre-release", attributeName: "restore", valuesToAdd: ["all"] } }));
    expect(share?.action).toBe("EXTERNAL_AWS_DATA_SHARED");
    expect(share?.releaseWindowApplies).toBeUndefined();
  });

  it("EB env change keeps variable names and never their values", () => {
    const ev = classifyCloudTrail(trail({
      eventSource: "elasticbeanstalk.amazonaws.com",
      eventName: "UpdateEnvironment",
      requestParameters: {
        environmentName: "nolsaf-prod",
        optionSettings: [
          { namespace: "aws:elasticbeanstalk:application:environment", optionName: "JWT_SECRET", value: "super-secret-value-123" },
          { namespace: "aws:autoscaling:asg", optionName: "MinSize", value: "2" },
        ],
      },
    }));
    expect(ev?.rule).toBe("R20");
    expect(ev?.summary.variables).toEqual(["JWT_SECRET"]);
    expect(JSON.stringify(ev)).not.toContain("super-secret-value-123");
  });

  it("turning off CloudTrail or the feed rule is R18", () => {
    expect(classifyCloudTrail(trail({ eventSource: "cloudtrail.amazonaws.com", eventName: "StopLogging", requestParameters: { name: "main" } }))?.rule).toBe("R18");
    expect(classifyCloudTrail(trail({ eventSource: "events.amazonaws.com", eventName: "DisableRule", requestParameters: { name: "nolsaf-security-feed" } }))?.rule).toBe("R18");
  });

  it("ignores events with no door meaning or no id", () => {
    expect(classifyCloudTrail(trail({ eventSource: "s3.amazonaws.com", eventName: "GetObject" }))).toBeNull();
    expect(classifyCloudTrail({ detail: { eventSource: "iam.amazonaws.com", eventName: "CreateUser" } })).toBeNull();
    expect(classifyCloudTrail(null)).toBeNull();
  });
});

describe("classifyGitHub", () => {
  const repo = { full_name: "nolsaf/nolsaf" };
  it("deploy keys, members and protection changes are R18", () => {
    expect(classifyGitHub("deploy_key", "d1", { action: "created", key: { title: "ci", key: "ssh-ed25519 AAAA" }, repository: repo })?.rule).toBe("R18");
    expect(JSON.stringify(classifyGitHub("deploy_key", "d1", { action: "created", key: { title: "ci", key: "ssh-ed25519 AAAA" }, repository: repo }))).not.toContain("AAAA");
    expect(classifyGitHub("member", "d2", { action: "added", member: { login: "x" }, repository: repo })?.rule).toBe("R18");
    expect(classifyGitHub("branch_protection_rule", "d3", { action: "deleted", rule: { name: "main" }, repository: repo })?.rule).toBe("R18");
    expect(classifyGitHub("branch_protection_rule", "d4", { action: "created", repository: repo })).toBeNull();
  });
  it("ping is recorded without a rule, pushes are ignored", () => {
    expect(classifyGitHub("ping", "d5", { hook_id: 9, repository: repo })?.rule).toBeNull();
    expect(classifyGitHub("push", "d6", { repository: repo })).toBeNull();
  });
});

describe("feed authentication", () => {
  it("AWS key needs 32+ chars configured and an exact match", () => {
    const key = "k".repeat(40);
    expect(feedKeyMatches(key, key)).toBe(true);
    expect(feedKeyMatches(`${key}x`, key)).toBe(false);
    expect(feedKeyMatches(undefined, key)).toBe(false);
    expect(feedKeyMatches("short", "short")).toBe(false);
  });
  it("GitHub HMAC is checked over the raw bytes", () => {
    const secret = "s".repeat(32);
    const raw = Buffer.from('{"zen":"x"}');
    const sig = `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}`;
    expect(githubSignatureValid(raw, sig, secret)).toBe(true);
    expect(githubSignatureValid(Buffer.from('{"zen":"y"}'), sig, secret)).toBe(false);
    expect(githubSignatureValid(raw, sig, undefined)).toBe(false);
  });
});
