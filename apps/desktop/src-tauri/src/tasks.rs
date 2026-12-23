//! 单模型只允许一个活动任务。短锁只保护登记与停止，推理期间不持锁。
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};

#[derive(Default, Clone)]
pub(crate) struct Tasks(Arc<Mutex<Option<Active>>>);
struct Active {
    id: String,
    cancelled: Arc<AtomicBool>,
}
pub(crate) struct Task {
    owner: Tasks,
    pub flag: Arc<AtomicBool>,
}

impl Tasks {
    pub fn start(&self, id: String) -> Result<Task, String> {
        if id.is_empty() {
            return Err("缺少任务编号".into());
        }
        let mut slot = self.0.lock().map_err(|_| "任务状态异常")?;
        if slot.is_some() {
            return Err("已有生成任务正在运行".into());
        }
        let flag = Arc::new(AtomicBool::new(false));
        *slot = Some(Active {
            id,
            cancelled: flag.clone(),
        });
        Ok(Task {
            owner: self.clone(),
            flag,
        })
    }
    pub fn cancel(&self, id: &str) -> Result<(), String> {
        let slot = self.0.lock().map_err(|_| "任务状态异常")?;
        if let Some(active) = slot.as_ref().filter(|a| a.id == id) {
            active.cancelled.store(true, Ordering::Relaxed);
        }
        Ok(())
    }
}
impl Task {
    pub fn check(&self) -> Result<(), String> {
        if self.flag.load(Ordering::Relaxed) {
            Err("已停止生成".into())
        } else {
            Ok(())
        }
    }
    fn release(&self) {
        let mut slot = self.owner.0.lock().unwrap_or_else(|e| e.into_inner());
        if slot
            .as_ref()
            .is_some_and(|a| Arc::ptr_eq(&self.flag, &a.cancelled))
        {
            *slot = None;
        }
    }
    pub fn finish<T>(self, value: T) -> Result<T, String> {
        self.release();
        self.check()?;
        Ok(value)
    }
}
impl Drop for Task {
    fn drop(&mut self) {
        self.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancellation_is_scoped_and_busy_start_cannot_reset_it() {
        let tasks = Tasks::default();
        let a = tasks.start("a".into()).unwrap();
        tasks.cancel("a").unwrap();
        assert!(tasks.start("b".into()).is_err());
        assert!(a.finish(1).is_err());
        let b = tasks.start("b".into()).unwrap();
        tasks.cancel("a").unwrap();
        assert_eq!(b.finish(2), Ok(2));
    }
    #[test]
    fn dropped_task_frees_slot() {
        let tasks = Tasks::default();
        drop(tasks.start("a".into()).unwrap());
        assert!(tasks.start("b".into()).is_ok());
    }
}
