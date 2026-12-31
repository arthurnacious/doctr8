//! Object storage for uploaded files (patient documents). An S3-compatible
//! client — MinIO locally, any S3-compatible store in production — so the
//! database only ever holds metadata, never file bytes.
use std::time::Duration;

use aws_sdk_s3::{
    Client,
    config::{BehaviorVersion, Credentials, Region},
    presigning::PresigningConfig,
    primitives::ByteStream,
};
use tokio::sync::OnceCell;

use crate::config::S3Config;

#[derive(Clone)]
pub struct ObjectStore {
    client: Client,
    bucket: String,
    download_ttl: Duration,
    bucket_ready: std::sync::Arc<OnceCell<()>>,
}

impl ObjectStore {
    pub fn new(cfg: &S3Config) -> Self {
        let credentials = Credentials::new(
            &cfg.access_key,
            &cfg.secret_key,
            None,
            None,
            "doctr8-config",
        );
        let config = aws_sdk_s3::Config::builder()
            .behavior_version(BehaviorVersion::latest())
            .endpoint_url(&cfg.endpoint)
            .region(Region::new(cfg.region.clone()))
            .credentials_provider(credentials)
            .force_path_style(cfg.force_path_style)
            .build();
        Self {
            client: Client::from_conf(config),
            bucket: cfg.bucket.clone(),
            download_ttl: Duration::from_secs(cfg.download_ttl_secs),
            bucket_ready: std::sync::Arc::new(OnceCell::new()),
        }
    }

    /// Create the bucket if it doesn't exist yet. Cheap to call repeatedly:
    /// only actually asks the store once per process.
    async fn ensure_bucket(&self) -> anyhow::Result<()> {
        self.bucket_ready
            .get_or_try_init(|| async {
                match self.client.head_bucket().bucket(&self.bucket).send().await {
                    Ok(_) => Ok(()),
                    Err(_) => self
                        .client
                        .create_bucket()
                        .bucket(&self.bucket)
                        .send()
                        .await
                        .map(|_| ())
                        .or_else(|e| {
                            // Another process won the race, or it already existed.
                            if e.to_string().contains("BucketAlreadyOwnedByYou")
                                || e.to_string().contains("BucketAlreadyExists")
                            {
                                Ok(())
                            } else {
                                Err(anyhow::anyhow!(e))
                            }
                        }),
                }
            })
            .await
            .map(|_| ())
    }

    pub async fn put(&self, key: &str, bytes: Vec<u8>, content_type: &str) -> anyhow::Result<()> {
        self.ensure_bucket().await?;
        self.client
            .put_object()
            .bucket(&self.bucket)
            .key(key)
            .content_type(content_type)
            .body(ByteStream::from(bytes))
            .send()
            .await?;
        Ok(())
    }

    /// Fetches an object's bytes directly — used only where the server
    /// itself needs the content (e.g. bundling a data-subject export into a
    /// ZIP), never as a substitute for `presigned_download_url`.
    pub async fn get(&self, key: &str) -> anyhow::Result<Vec<u8>> {
        let output = self
            .client
            .get_object()
            .bucket(&self.bucket)
            .key(key)
            .send()
            .await?;
        Ok(output.body.collect().await?.into_bytes().to_vec())
    }

    pub fn download_ttl_secs(&self) -> u64 {
        self.download_ttl.as_secs()
    }

    /// A time-limited link the client can download the object from directly.
    pub async fn presigned_download_url(
        &self,
        key: &str,
        filename: &str,
    ) -> anyhow::Result<String> {
        let disposition = format!("attachment; filename=\"{}\"", filename.replace('"', ""));
        let presigned = self
            .client
            .get_object()
            .bucket(&self.bucket)
            .key(key)
            .response_content_disposition(disposition)
            .presigned(PresigningConfig::expires_in(self.download_ttl)?)
            .await?;
        Ok(presigned.uri().to_string())
    }
}
