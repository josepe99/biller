//! `biller-edge`: the local server of a business. Sells without internet and syncs with the cloud later.
#![forbid(unsafe_code)]

mod config;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use config::Config;
use edge_api::{AppState, SyncInfo};
use edge_store::Store;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

#[derive(Parser)]
#[command(name = "biller-edge", version, about = "Local server of the POS (offline mode)")]
struct Cli {
    /// Configuration file (TOML). Missing file = defaults.
    #[arg(long, default_value = "biller-edge.toml", global = true)]
    config: PathBuf,
    #[command(subcommand)]
    command: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Start the server
    Run,
    /// Link this server to the cloud with the one-time code shown in the admin screen
    Pair {
        #[arg(long)]
        code: String,
        /// Cloud address (defaults to cloud_url of the config file)
        #[arg(long)]
        cloud_url: Option<String>,
        /// Name shown in the cloud
        #[arg(long, default_value = "biller-edge")]
        name: String,
    },
    /// Show the state of the local database
    Status,
    /// Copy the database to a backup file now
    Backup,
    /// Write the commands that were not synced to a JSON file (manual rescue)
    ExportOutbox {
        #[arg(long)]
        out: PathBuf,
    },
    /// Delete the local database (asks no questions: use only on a retired machine)
    Wipe {
        #[arg(long)]
        yes: bool,
    },
    /// Load reference data from a fixture (development and tests only)
    #[cfg(feature = "test-support")]
    DevSeed {
        #[arg(long)]
        fixture: PathBuf,
    },
}

fn main() -> Result<()> {
    let cli = Cli::parse();
    let cfg = Config::load(&cli.config)?;
    std::fs::create_dir_all(&cfg.data_dir).context("cannot create data_dir")?;
    let _log_guard = init_logging(&cfg)?;
    let db_path = cfg.data_dir.join("biller-edge.db");

    match cli.command {
        Cmd::Run => tokio::runtime::Builder::new_multi_thread().enable_all().build()?.block_on(run(cfg, db_path)),
        Cmd::Pair { code, cloud_url, name } => {
            let url = cloud_url
                .or(cfg.cloud_url.clone())
                .context("falta la dirección de la nube: usa --cloud-url o cloud_url en el archivo de configuración")?;
            let store = Arc::new(Store::open(&db_path)?);
            let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build()?;
            rt.block_on(edge_sync::Engine::pair(
                store.clone(),
                &url,
                &code,
                &name,
                env!("CARGO_PKG_VERSION"),
                edge_sync::SyncConfig::default(),
            ))
            .map_err(|e| anyhow::anyhow!("no se pudo emparejar: {e}"))?;
            println!("paired with {url}; invoice numbers and reference data downloaded");
            Ok(())
        }
        Cmd::Status => {
            let store = Store::open(&db_path)?;
            let (pending, applied, rejected) = store.read(edge_store::outbox::counts)?;
            println!("schema: {}", store.schema_version()?);
            println!("outbox: {pending} pending, {applied} applied, {rejected} rejected");
            Ok(())
        }
        Cmd::Backup => {
            let store = Store::open(&db_path)?;
            let dest = backup(&store, &cfg)?;
            println!("backup written to {}", dest.display());
            Ok(())
        }
        Cmd::ExportOutbox { out } => {
            let store = Store::open(&db_path)?;
            let rows = store.read(|c| edge_store::outbox::list(c, None))?;
            std::fs::write(&out, serde_json::to_vec_pretty(&rows)?)?;
            println!("{} commands written to {}", rows.len(), out.display());
            Ok(())
        }
        Cmd::Wipe { yes } => {
            if !yes {
                anyhow::bail!("this deletes the local database; run again with --yes");
            }
            for ext in ["", "-wal", "-shm"] {
                let p = PathBuf::from(format!("{}{ext}", db_path.display()));
                if p.exists() {
                    std::fs::remove_file(&p)?;
                }
            }
            println!("local database deleted");
            Ok(())
        }
        #[cfg(feature = "test-support")]
        Cmd::DevSeed { fixture } => {
            let store = Store::open(&db_path)?;
            store.seed(&serde_json::from_str(&std::fs::read_to_string(&fixture)?)?)?;
            println!("seeded from {}", fixture.display());
            Ok(())
        }
    }
}

fn init_logging(cfg: &Config) -> Result<tracing_appender::non_blocking::WorkerGuard> {
    std::fs::create_dir_all(&cfg.log_dir).context("cannot create log_dir")?;
    let file = tracing_appender::rolling::daily(&cfg.log_dir, "biller-edge.log");
    let (writer, guard) = tracing_appender::non_blocking(file);
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| tracing_subscriber::EnvFilter::new(&cfg.log_level)),
        )
        .with_writer(writer)
        .with_ansi(false)
        .init();
    Ok(guard)
}

/// Daily copy with rotation: keeps the newest `keep` files.
fn backup(store: &Store, cfg: &Config) -> Result<PathBuf> {
    let dir = cfg.data_dir.join("backups");
    std::fs::create_dir_all(&dir)?;
    let name = format!("biller-edge-{}.db", chrono_free_stamp());
    let dest = dir.join(name);
    store.backup_to(&dest)?;
    let mut files: Vec<_> =
        std::fs::read_dir(&dir)?.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "db")).collect();
    files.sort();
    while files.len() > cfg.backups_to_keep {
        std::fs::remove_file(files.remove(0))?;
    }
    Ok(dest)
}

fn chrono_free_stamp() -> String {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    format!("{secs:012}")
}

async fn run(cfg: Config, db_path: PathBuf) -> Result<()> {
    let store = Arc::new(Store::open(&db_path).context("cannot open the local database")?);
    tracing::info!(db = %db_path.display(), schema = store.schema_version()?, "database ready");

    // Sync engine: only when this server was paired with the cloud (iller-edge pair).
    let handle = edge_sync::SyncHandle::new();
    let (stop_tx, stop_rx) = tokio::sync::watch::channel(false);
    let engine_task = match store.sync_creds()? {
        Some(creds) => {
            handle.update(|s| s.paired = true);
            let client = edge_sync::CloudClient::new(&creds.cloud_url, Some((creds.edge_id, creds.api_key)))?;
            let engine = edge_sync::Engine::new(store.clone(), client, handle.clone(), edge_sync::SyncConfig::default());
            tracing::info!(cloud = %creds.cloud_url, "sync engine started");
            let stop = stop_rx.clone();
            Some(tokio::spawn(async move { engine.run(stop).await }))
        }
        None => {
            tracing::warn!("not paired with the cloud: working locally only (run iller-edge pair --code ...)");
            None
        }
    };
    let sync = Arc::new(SyncAdapter { handle, store: store.clone() });

    let state = AppState { store: store.clone(), version: env!("CARGO_PKG_VERSION"), sync };
    let app = edge_api::router(state);
    let listener = tokio::net::TcpListener::bind(&cfg.listen).await.with_context(|| format!("cannot listen on {}", cfg.listen))?;
    tracing::info!(listen = %cfg.listen, "biller-edge started");
    println!("biller-edge listening on {}", cfg.listen);

    let reaper = tokio::spawn(housekeeping(store.clone(), cfg.clone(), stop_rx));

    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            shutdown_signal().await;
            tracing::info!("shutting down: finishing in-flight requests");
        })
        .await?;
    let _ = stop_tx.send(true);
    let _ = reaper.await;
    if let Some(task) = engine_task {
        let _ = task.await;
    }
    tracing::info!("stopped");
    Ok(())
}

/// Expires sessions, closes idle registers and takes the daily backup. Stops when asked, never in the
/// middle of a transaction (each step is one blocking call).
async fn housekeeping(store: Arc<Store>, cfg: Config, mut stop: tokio::sync::watch::Receiver<bool>) {
    let mut last_backup = std::time::Instant::now() - Duration::from_secs(86_400);
    loop {
        let s = store.clone();
        match tokio::task::spawn_blocking(move || s.sweep_inactivity()).await {
            Ok(Ok(n)) if n > 0 => tracing::info!(closed = n, "idle cash registers closed"),
            Ok(Err(e)) => tracing::error!("inactivity sweep failed: {e}"),
            _ => {}
        }
        if last_backup.elapsed() >= Duration::from_secs(86_400) {
            let (s, c) = (store.clone(), cfg.clone());
            match tokio::task::spawn_blocking(move || backup(&s, &c)).await {
                Ok(Ok(p)) => tracing::info!(file = %p.display(), "backup written"),
                Ok(Err(e)) => tracing::error!("backup failed: {e}"),
                Err(e) => tracing::error!("backup task failed: {e}"),
            }
            last_backup = std::time::Instant::now();
        }
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(cfg.housekeeping_seconds)) => {}
            _ = stop.changed() => return,
        }
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = term => {} }
}

/// Connects the sync engine to `/v1/sync/*` and the settings screen.
struct SyncAdapter {
    handle: edge_sync::SyncHandle,
    store: Arc<Store>,
}

impl SyncInfo for SyncAdapter {
    fn status(&self) -> serde_json::Value {
        let mut status = self.handle.to_json();
        // numbers left per checkout: the screen warns the cashier before they run out
        if let (Some(o), Ok(blocks)) = (status.as_object_mut(), self.store.block_reports()) {
            o.insert("blocks".into(), serde_json::json!(blocks));
        }
        status
    }

    fn online(&self) -> bool {
        self.handle.snapshot().online
    }

    fn trigger(&self) {
        self.handle.trigger();
    }
}
