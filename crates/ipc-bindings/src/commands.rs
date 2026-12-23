//! 从宿主源码提取命令和参数，检查工具无需启动 Tauri。
use heck::ToLowerCamelCase;
use std::{collections::BTreeMap, error::Error, fs, path::Path};
use syn::{punctuated::Punctuated, visit::Visit, Expr, FnArg, Pat, Token, Type};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Default)]
struct Registry {
    handlers: Vec<String>,
    manifest: Vec<String>,
}

impl<'ast> Visit<'ast> for Registry {
    fn visit_macro(&mut self, mac: &'ast syn::Macro) {
        if mac
            .path
            .segments
            .last()
            .is_some_and(|s| s.ident == "generate_handler")
        {
            let paths = mac
                .parse_body_with(Punctuated::<syn::Path, Token![,]>::parse_terminated)
                .expect("无法解析 generate_handler!");
            for path in paths {
                self.handlers
                    .push(path.segments.last().unwrap().ident.to_string());
            }
        }
    }
    fn visit_expr_method_call(&mut self, call: &'ast syn::ExprMethodCall) {
        if call.method == "commands" {
            if let Some(Expr::Reference(arg)) = call.args.first() {
                if let Expr::Array(items) = arg.expr.as_ref() {
                    for entry in &items.elems {
                        if let Expr::Lit(lit) = entry {
                            if let syn::Lit::Str(name) = &lit.lit {
                                self.manifest.push(name.value());
                            }
                        }
                    }
                }
            }
        }
        syn::visit::visit_expr_method_call(self, call);
    }
}

fn arguments(fun: &syn::ItemFn) -> Result<Vec<String>> {
    let mut keys = Vec::new();
    for arg in &fun.sig.inputs {
        let FnArg::Typed(param) = arg else {
            return Err("命令不支持 self 参数".into());
        };
        if let Type::Path(ty) = param.ty.as_ref() {
            if ty.path.segments.last().is_some_and(|s| {
                matches!(
                    s.ident.to_string().as_str(),
                    "State" | "AppHandle" | "Window" | "WebviewWindow"
                )
            }) {
                continue;
            }
        }
        let Pat::Ident(name) = param.pat.as_ref() else {
            return Err("命令参数需使用标识符".into());
        };
        keys.push(name.ident.to_string().to_lower_camel_case());
    }
    Ok(keys)
}

fn collect(dir: &Path, commands: &mut BTreeMap<String, Vec<String>>) -> Result<()> {
    for file in fs::read_dir(dir)? {
        let path = file?.path();
        if path.is_dir() {
            collect(&path, commands)?;
            continue;
        }
        if !path.extension().is_some_and(|ext| ext == "rs") {
            continue;
        }
        for item in syn::parse_file(&fs::read_to_string(&path)?)?.items {
            let syn::Item::Fn(fun) = item else { continue };
            if !fun.attrs.iter().any(|a| {
                a.path()
                    .segments
                    .last()
                    .is_some_and(|s| s.ident == "command")
            }) {
                continue;
            }
            let name = fun.sig.ident.to_string();
            if commands.insert(name.clone(), arguments(&fun)?).is_some() {
                return Err(format!("重复命令 {name}").into());
            }
        }
    }
    Ok(())
}

pub fn report() -> Result<()> {
    let host = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/desktop/src-tauri");
    let mut commands = BTreeMap::new();
    collect(&host.join("src"), &mut commands)?;
    let mut registry = Registry::default();
    for file in ["src/lib.rs", "build.rs"] {
        registry.visit_file(&syn::parse_file(&fs::read_to_string(host.join(file))?)?);
    }
    println!(
        "{}",
        serde_json::json!({"commands":commands,"handlers":registry.handlers,"manifest":registry.manifest})
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ipc_arguments_exclude_injected_state() {
        let f: syn::ItemFn = syn::parse_quote!(
            fn generate(
                app: tauri::AppHandle,
                state: State<'_, Studio>,
                project_id: Option<String>,
                progress: Channel<Progress>,
            ) {
            }
        );
        assert_eq!(arguments(&f).unwrap(), ["projectId", "progress"]);
    }
}
