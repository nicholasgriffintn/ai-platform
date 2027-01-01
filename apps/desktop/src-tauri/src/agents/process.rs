use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::timestamp;

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AgentDriver {
    ClaudeCode,
    Codex,
    Copilot,
    Cursor,
    Gemini,
    Grok,
    MistralVibe,
    #[serde(rename = "opencode")]
    OpenCode,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum AgentLaunch {
    Direct {
        args: &'static [&'static str],
    },
    Adapter {
        package: &'static str,
        executable_variable: &'static str,
    },
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentProgram {
    pub driver: AgentDriver,
    pub program: &'static str,
    pub version_args: &'static [&'static str],
    pub readiness_args: Option<&'static [&'static str]>,
    pub min_version: &'static str,
    pub launch: AgentLaunch,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryGrant {
    pub id: String,
    pub path: PathBuf,
    pub label: String,
    pub approved_at: String,
    pub last_used_at: Option<String>,
    pub is_git_repo: bool,
}

#[derive(Default)]
pub struct DirectoryGrants {
    grants: Mutex<HashMap<String, DirectoryGrant>>,
}

impl DirectoryGrants {
    pub fn from_grants(grants: Vec<DirectoryGrant>) -> Self {
        Self {
            grants: Mutex::new(
                grants
                    .into_iter()
                    .map(|grant| (grant.id.clone(), grant))
                    .collect(),
            ),
        }
    }

    pub fn add(&self, path: &Path) -> Result<DirectoryGrant, ProcessRefusal> {
        let path = canonical_directory(path)?;
        let id = format!(
            "directory-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_err(|_| ProcessRefusal::InvalidDirectory)?
                .as_nanos()
        );
        let approved_at = timestamp();
        let label = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("Workspace")
            .to_string();
        let is_git_repo = git_head(&path).is_ok();
        let grant = DirectoryGrant {
            id: id.clone(),
            path,
            label,
            approved_at,
            last_used_at: None,
            is_git_repo,
        };

        self.grants
            .lock()
            .map_err(|_| ProcessRefusal::InvalidDirectory)?
            .insert(id, grant.clone());

        Ok(grant)
    }

    pub fn find_by_path(&self, path: &Path) -> Option<DirectoryGrant> {
        self.grants
            .lock()
            .ok()?
            .values()
            .find(|grant| grant.path == path)
            .cloned()
    }

    pub fn get(&self, id: &str) -> Result<DirectoryGrant, ProcessRefusal> {
        self.grants
            .lock()
            .map_err(|_| ProcessRefusal::InvalidDirectory)?
            .get(id)
            .cloned()
            .ok_or(ProcessRefusal::DirectoryOutsideGrant)
    }

    pub fn remove(&self, id: &str) -> Result<(), ProcessRefusal> {
        self.grants
            .lock()
            .map_err(|_| ProcessRefusal::InvalidDirectory)?
            .remove(id)
            .map(|_| ())
            .ok_or(ProcessRefusal::DirectoryOutsideGrant)
    }

    pub fn touch(&self, id: &str, at: String) -> Result<(), ProcessRefusal> {
        let mut grants = self
            .grants
            .lock()
            .map_err(|_| ProcessRefusal::InvalidDirectory)?;
        let grant = grants
            .get_mut(id)
            .ok_or(ProcessRefusal::DirectoryOutsideGrant)?;
        grant.last_used_at = Some(at);
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentBilling {
    Subscription,
    ApiKey,
    Unknown,
}

#[derive(Clone, Debug, Serialize)]
#[serde(
    tag = "state",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum AgentToolState {
    Missing {
        checked_at: String,
    },
    Present {
        checked_at: String,
        version: Option<String>,
    },
    RuntimeMissing {
        checked_at: String,
        version: String,
    },
    SignedOut {
        checked_at: String,
        version: Option<String>,
    },
    Ready {
        checked_at: String,
        version: String,
        billing: AgentBilling,
    },
    UnsupportedVersion {
        checked_at: String,
        version: String,
        minimum: String,
    },
}

#[derive(Debug, Eq, PartialEq)]
pub enum ProcessRefusal {
    InvalidDirectory,
    DirectoryOutsideGrant,
    UnsafeDirectory,
    MissingHead,
    NotInstalled,
    NodeMissing,
}

const MIN_NODE_MAJOR: u64 = 22;

pub fn read_billing(driver: AgentDriver, readiness: &str) -> AgentBilling {
    match driver {
        AgentDriver::ClaudeCode => {
            let method = serde_json::from_str::<serde_json::Value>(readiness)
                .ok()
                .and_then(|value| value.get("authMethod")?.as_str().map(str::to_string));

            match method.as_deref() {
                Some("claude.ai") | Some("oauth_token") => AgentBilling::Subscription,
                Some("api_key") => AgentBilling::ApiKey,
                _ => AgentBilling::Unknown,
            }
        }
        AgentDriver::Codex if readiness.contains("ChatGPT") => AgentBilling::Subscription,
        AgentDriver::Codex if readiness.contains("API key") => AgentBilling::ApiKey,
        _ => AgentBilling::Unknown,
    }
}

pub fn program_for(driver: AgentDriver) -> AgentProgram {
    match driver {
        AgentDriver::ClaudeCode => AgentProgram {
            driver,
            program: "claude",
            version_args: &["--version"],
            readiness_args: Some(&["auth", "status"]),
            min_version: "2.1.327",
            launch: AgentLaunch::Adapter {
                package: "@agentclientprotocol/claude-agent-acp@0.120.1",
                executable_variable: "CLAUDE_CODE_EXECUTABLE",
            },
        },
        AgentDriver::Codex => AgentProgram {
            driver,
            program: "codex",
            version_args: &["--version"],
            readiness_args: Some(&["login", "status"]),
            min_version: "0.153.4",
            launch: AgentLaunch::Adapter {
                package: "@agentclientprotocol/codex-acp@2.18.0",
                executable_variable: "CODEX_PATH",
            },
        },
        AgentDriver::Copilot => AgentProgram {
            driver,
            program: "copilot",
            version_args: &["--version"],
            readiness_args: None,
            min_version: "1.0.129",
            launch: AgentLaunch::Direct { args: &["--acp"] },
        },
        AgentDriver::Cursor => AgentProgram {
            driver,
            program: "cursor-agent",
            version_args: &["--version"],
            readiness_args: Some(&["status"]),
            min_version: "1.0.0",
            launch: AgentLaunch::Direct { args: &["acp"] },
        },
        AgentDriver::Gemini => AgentProgram {
            driver,
            program: "gemini",
            version_args: &["--version"],
            readiness_args: None,
            min_version: "0.74.1",
            launch: AgentLaunch::Direct { args: &["--acp"] },
        },
        AgentDriver::Grok => AgentProgram {
            driver,
            program: "grok",
            version_args: &["--version"],
            readiness_args: Some(&["models"]),
            min_version: "0.1.42",
            launch: AgentLaunch::Direct {
                args: &["agent", "stdio"],
            },
        },
        AgentDriver::MistralVibe => AgentProgram {
            driver,
            program: "vibe-acp",
            version_args: &["--version"],
            readiness_args: None,
            min_version: "3.2.9",
            launch: AgentLaunch::Direct { args: &[] },
        },
        AgentDriver::OpenCode => AgentProgram {
            driver,
            program: "opencode",
            version_args: &["--version"],
            readiness_args: Some(&["auth", "list"]),
            min_version: "1.0.0",
            launch: AgentLaunch::Direct { args: &["acp"] },
        },
    }
}

pub async fn probe(driver: AgentDriver, checked_at: String) -> AgentToolState {
    let program = program_for(driver);
    let output = match crate::programs::probe_output(program.program, program.version_args).await {
        Ok(output) => output,
        Err(cause) if cause.kind() == std::io::ErrorKind::NotFound => {
            return AgentToolState::Missing { checked_at }
        }
        Err(_) => {
            return AgentToolState::Present {
                checked_at,
                version: None,
            }
        }
    };

    let version_output = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let version = version_output
        .split_whitespace()
        .find(|part| {
            part.chars()
                .next()
                .is_some_and(|value| value.is_ascii_digit())
        })
        .unwrap_or_default()
        .trim_end_matches('.')
        .to_string();

    if !output.status.success() {
        if !version.is_empty() {
            return AgentToolState::Present {
                checked_at,
                version: Some(version),
            };
        }

        return AgentToolState::SignedOut {
            checked_at,
            version: (!version_output.is_empty()).then_some(version_output),
        };
    }

    if version.is_empty() {
        return AgentToolState::SignedOut {
            checked_at,
            version: (!version_output.is_empty()).then_some(version_output),
        };
    }

    if compare_versions(&version, program.min_version).is_lt() {
        return AgentToolState::UnsupportedVersion {
            checked_at,
            version,
            minimum: program.min_version.to_string(),
        };
    }

    if matches!(program.launch, AgentLaunch::Adapter { .. }) && !has_supported_node().await {
        return AgentToolState::RuntimeMissing {
            checked_at,
            version,
        };
    }

    let mut billing = AgentBilling::Unknown;

    if let Some(readiness_args) = program.readiness_args {
        let ready = match crate::programs::probe_output(program.program, readiness_args).await {
            Ok(output) if output.status.success() => {
                let stdout = String::from_utf8_lossy(&output.stdout).to_string();
                let text = format!("{stdout}{}", String::from_utf8_lossy(&output.stderr));
                billing = read_billing(
                    driver,
                    if driver == AgentDriver::ClaudeCode {
                        &stdout
                    } else {
                        &text
                    },
                );
                driver != AgentDriver::OpenCode || opencode_has_credentials(&stdout)
            }
            _ => false,
        };

        if !ready {
            return AgentToolState::SignedOut {
                checked_at,
                version: Some(version),
            };
        }
    }

    AgentToolState::Ready {
        checked_at,
        version,
        billing,
    }
}

async fn has_supported_node() -> bool {
    if !crate::programs::resolve_program("npx").is_file() {
        return false;
    }

    match crate::programs::probe_output("node", &["--version"]).await {
        Ok(output) if output.status.success() => {
            node_major(&String::from_utf8_lossy(&output.stdout))
                .is_some_and(|major| major >= MIN_NODE_MAJOR)
        }
        _ => false,
    }
}

fn node_major(version: &str) -> Option<u64> {
    version
        .trim()
        .strip_prefix('v')?
        .split('.')
        .next()?
        .parse()
        .ok()
}

fn opencode_has_credentials(output: &str) -> bool {
    output
        .split_whitespace()
        .collect::<Vec<_>>()
        .windows(2)
        .any(|words| {
            words[0].parse::<usize>().is_ok_and(|count| count > 0)
                && matches!(words[1], "credentials" | "environment")
        })
}

fn compare_versions(left: &str, right: &str) -> std::cmp::Ordering {
    let left_parts = left.split('.').map(|part| part.parse::<u64>().unwrap_or(0));
    let right_parts = right
        .split('.')
        .map(|part| part.parse::<u64>().unwrap_or(0));

    left_parts
        .zip(right_parts)
        .map(|(left, right)| left.cmp(&right))
        .find(|ordering| !ordering.is_eq())
        .unwrap_or_else(|| left.split('.').count().cmp(&right.split('.').count()))
}

pub fn work_folder_name(name: &str) -> Option<String> {
    let cleaned: String = name
        .chars()
        .map(|character| {
            if character.is_alphanumeric()
                || character == ' '
                || character == '-'
                || character == '_'
            {
                character
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches(|character: char| character == '-' || character.is_whitespace())
        .chars()
        .take(60)
        .collect();

    (!cleaned.is_empty()).then_some(cleaned)
}

pub fn work_directory(name: &str) -> Option<PathBuf> {
    Some(
        dirs_home()
            .join("Polychat Work")
            .join(work_folder_name(name)?),
    )
}

pub fn canonical_directory(path: &Path) -> Result<PathBuf, ProcessRefusal> {
    let canonical = path
        .canonicalize()
        .map_err(|_| ProcessRefusal::InvalidDirectory)?;

    if !canonical.is_dir() {
        return Err(ProcessRefusal::InvalidDirectory);
    }

    let home = dirs_home();
    let is_system = canonical.starts_with("/System")
        || canonical.starts_with("/usr")
        || canonical.starts_with("/bin")
        || canonical.starts_with("/sbin")
        || canonical.starts_with("/etc");

    if canonical.parent().is_none() || canonical == home || is_system {
        return Err(ProcessRefusal::UnsafeDirectory);
    }

    Ok(canonical)
}

pub fn dirs_home() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/nonexistent"))
}

pub fn ensure_directory_grant(
    requested: &Path,
    grant: &DirectoryGrant,
) -> Result<PathBuf, ProcessRefusal> {
    let canonical = canonical_directory(requested)?;

    if !canonical.starts_with(&grant.path) {
        return Err(ProcessRefusal::DirectoryOutsideGrant);
    }

    Ok(canonical)
}

pub fn git_head(path: &Path) -> Result<String, ProcessRefusal> {
    let output = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(path)
        .output()
        .map_err(|_| ProcessRefusal::MissingHead)?;

    if !output.status.success() {
        return Err(ProcessRefusal::MissingHead);
    }

    String::from_utf8(output.stdout)
        .map(|head| head.trim().to_string())
        .ok()
        .filter(|head| !head.is_empty())
        .ok_or(ProcessRefusal::MissingHead)
}

#[cfg(test)]
mod tests {
    #[test]
    fn opencode_readiness_requires_a_configured_provider() {
        assert!(!super::opencode_has_credentials("└  0 credentials\n"));
        assert!(super::opencode_has_credentials("└  1 credentials\n"));
        assert!(super::opencode_has_credentials(
            "└  0 credentials\n┌  Environment\n└  1 environment variable\n"
        ));
        assert!(!super::opencode_has_credentials("Unexpected output"));
    }
    #[test]
    fn agent_probe_wire_contract_matches_desktop() {
        let probe = super::AgentToolState::Ready {
            checked_at: "2026-09-08T10:00:00Z".to_string(),
            version: "1.0.0".to_string(),
            billing: super::AgentBilling::Subscription,
        };
        assert_eq!(
            serde_json::to_value(probe).unwrap(),
            serde_json::json!({
                "state": "ready", "checkedAt": "2026-09-08T10:00:00Z", "version": "1.0.0",
                "billing": "subscription"
            })
        );
        assert_eq!(
            serde_json::from_str::<super::AgentDriver>("\"opencode\"").unwrap(),
            super::AgentDriver::OpenCode
        );
    }
    use super::*;

    #[cfg(unix)]
    #[test]
    fn reads_which_login_an_agent_bills_against() {
        assert_eq!(
            read_billing(
                AgentDriver::ClaudeCode,
                r#"{"loggedIn":true,"authMethod":"api_key"}"#
            ),
            AgentBilling::ApiKey
        );
        assert_eq!(
            read_billing(
                AgentDriver::ClaudeCode,
                r#"{"loggedIn":true,"authMethod":"claude.ai"}"#
            ),
            AgentBilling::Subscription
        );
        assert_eq!(
            read_billing(AgentDriver::Codex, "Logged in using ChatGPT"),
            AgentBilling::Subscription
        );
        assert_eq!(
            read_billing(AgentDriver::Codex, "Logged in using an API key - sk-***"),
            AgentBilling::ApiKey
        );
    }

    #[test]
    fn keeps_work_folders_inside_one_named_folder() {
        assert_eq!(
            work_folder_name("Northstar Studio").as_deref(),
            Some("Northstar Studio")
        );
        assert_eq!(work_folder_name("../../etc").as_deref(), Some("etc"));
        assert_eq!(work_folder_name("a/b\\c").as_deref(), Some("a-b-c"));
        assert_eq!(work_folder_name(" .. "), None);
    }

    #[test]
    fn refuses_a_granted_symlink_that_resolves_outside_the_directory() {
        let root =
            std::env::temp_dir().join(format!("polychat-process-root-{}", std::process::id()));
        let outside =
            std::env::temp_dir().join(format!("polychat-process-outside-{}", std::process::id()));
        std::fs::create_dir_all(&root).expect("root");
        std::fs::create_dir_all(&outside).expect("outside");
        let link = root.join("link");

        std::os::unix::fs::symlink(&outside, &link).expect("symlink");

        let grant = DirectoryGrant {
            id: "directory-1".to_string(),
            path: canonical_directory(&root).expect("canonical root"),
            label: "root".to_string(),
            approved_at: "now".to_string(),
            last_used_at: None,
            is_git_repo: false,
        };

        assert_eq!(
            ensure_directory_grant(&link, &grant),
            Err(ProcessRefusal::DirectoryOutsideGrant)
        );

        std::fs::remove_dir_all(root).expect("remove root");
        std::fs::remove_dir_all(outside).expect("remove outside");
    }
}
