//! 项目用例、索引与存储格式。
mod catalog;
pub mod commands;
mod migration;
mod repository;
mod service;
mod summary;
use core_domain::Project;
pub use service::generation_context;
use std::path::PathBuf;
type Located = (PathBuf, Project);
type Listing<T = Project> = (PathBuf, Vec<(PathBuf, T)>);
