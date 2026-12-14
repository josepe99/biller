use anyhow::{Context, Result};
use serde::Deserialize;
use std::path::{Path, PathBuf};

/// Startup settings only. Business data and the cloud API key live in the database, not here.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct Config {
    pub listen: String,
    pub data_dir: PathBuf,
    pub log_dir: PathBuf,
    pub log_level: String,
    pub cloud_url: Option<String>,
    pub backups_to_keep: usize,
    pub housekeeping_seconds: u64,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            listen: "0.0.0.0:8080".into(),
            data_dir: "data".into(),
            log_dir: "logs".into(),
            log_level: "info".into(),
            cloud_url: None,
            backups_to_keep: 14,
            housekeeping_seconds: 30,
        }
    }
}

impl Config {
    pub fn load(path: &Path) -> Result<Self> {
        if !path.exists() {
            return Ok(Self::default());
        }
        let text = std::fs::read_to_string(path).with_context(|| format!("cannot read {}", path.display()))?;
        toml::from_str(&text).with_context(|| format!("invalid configuration in {}", path.display()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_apply_when_the_file_is_missing_or_partial() {
        assert_eq!(Config::load(Path::new("no-such-file.toml")).unwrap().listen, "0.0.0.0:8080");
        let c: Config = toml::from_str("listen = \"127.0.0.1:9000\"\nbackups_to_keep = 3").unwrap();
        assert_eq!((c.listen.as_str(), c.backups_to_keep, c.housekeeping_seconds), ("127.0.0.1:9000", 3, 30));
    }

    #[test]
    fn a_broken_file_is_an_error_not_a_silent_default() {
        let dir = std::env::temp_dir().join(format!("cfg-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("x.toml");
        std::fs::write(&p, "listen = [").unwrap();
        assert!(Config::load(&p).is_err());
    }
}
