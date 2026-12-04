//! Finds a project's MDX components and reads their props, for the component builder.

mod prop_types;
pub mod starlight;

use crate::models::{ComponentFramework, MdxComponent, PropInfo, PropKind};
use crate::utils::validate_project_path;
pub(crate) use prop_types::export_name;
use prop_types::{
    astro_frontmatter, default_text, destructured_defaults, untyped_props, unwrap_ts_expr,
    PropResolver, SourceModule,
};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use swc_common::{Span, Spanned};
use swc_ecma_ast::*;
use swc_ecma_visit::{Visit, VisitWith};
use walkdir::WalkDir;

/// The packages in the project's `package.json` dependencies and devDependencies
pub fn package_dependencies(project_root: &Path) -> HashSet<String> {
    let Ok(text) = fs::read_to_string(project_root.join("package.json")) else {
        return HashSet::new();
    };
    let Ok(package) = serde_json::from_str::<serde_json::Value>(&text) else {
        return HashSet::new();
    };
    ["dependencies", "devDependencies"]
        .iter()
        .filter_map(|key| package[key].as_object())
        .flat_map(|deps| deps.keys().cloned())
        .collect()
}

/// Detects the framework based on file extension
fn detect_framework(path: &Path) -> ComponentFramework {
    match path.extension().and_then(|s| s.to_str()) {
        Some("astro") => ComponentFramework::Astro,
        Some("tsx" | "jsx") => ComponentFramework::React,
        Some("vue") => ComponentFramework::Vue,
        Some("svelte") => ComponentFramework::Svelte,
        _ => ComponentFramework::Astro, // fallback
    }
}

/// Reads every component in `mdx_directory` (relative to the project root).
/// Files that can't be read are logged and skipped.
pub fn scan(project_root: &Path, mdx_directory: &str) -> Vec<MdxComponent> {
    let mdx_dir = project_root.join(mdx_directory);

    // Validate the MDX directory is within project bounds
    if !mdx_dir.exists() {
        log::debug!(
            "Astro Editor [MDX] Directory not found: {}",
            mdx_dir.display()
        );
        return vec![];
    }
    if let Err(e) = validate_project_path(&mdx_dir, project_root) {
        log::warn!(
            "Astro Editor [MDX] Directory outside project bounds: {}: {e}",
            mdx_dir.display()
        );
        return vec![];
    }

    let mut components = Vec::new();

    for entry in WalkDir::new(&mdx_dir)
        .follow_links(true)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let path = entry.path();

        // Only process supported component files
        let ext = path.extension().and_then(|s| s.to_str());
        if !matches!(ext, Some("astro" | "tsx" | "jsx" | "vue" | "svelte")) {
            continue;
        }

        // Skip index files
        if path.file_stem().and_then(|s| s.to_str()) == Some("index") {
            continue;
        }

        // Validate each component file is within project bounds
        match validate_project_path(path, project_root) {
            Ok(_) => match parse_component(path, project_root, detect_framework(path)) {
                Ok(component) => components.push(component),
                Err(e) => log::warn!(
                    "Astro Editor [MDX] Error parsing MDX component {}: {e}",
                    path.display()
                ),
            },
            Err(e) => {
                log::warn!(
                    "Astro Editor [MDX] Skipping file outside project directory: {}: {e}",
                    path.display()
                );
                continue;
            }
        }
    }

    log::debug!(
        "Astro Editor [MDX] Found {} components in {}",
        components.len(),
        mdx_dir.display()
    );

    components
}

/// Where a component's source lives, so its relative type imports can be followed
#[derive(Clone, Copy)]
struct Location<'a> {
    file: &'a Path,
    root: &'a Path,
}

/// What we read from a component's source
#[derive(Default)]
struct ParsedProps {
    props: Vec<PropInfo>,
    has_slot: bool,
    description: Option<String>,
    named_export: bool,
}

fn parse_component(
    path: &Path,
    project_root: &Path,
    framework: ComponentFramework,
) -> Result<MdxComponent, String> {
    let content = fs::read_to_string(path).map_err(|e| format!("Failed to read file: {e}"))?;
    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or("Invalid filename")?
        .to_string();
    let file_path = path
        .strip_prefix(project_root)
        .unwrap_or(path)
        .to_string_lossy()
        .to_string();
    let location = Some(Location {
        file: path,
        root: project_root,
    });

    // A component whose code we can't parse is still listed, with no props
    let parsed = match framework {
        ComponentFramework::Astro => {
            parse_astro_props(&content, location).unwrap_or_else(|_| ParsedProps {
                has_slot: astro_has_slot(&content),
                ..Default::default()
            })
        }
        ComponentFramework::React => {
            parse_react_props(&content, &name, location).unwrap_or_default()
        }
        ComponentFramework::Vue => parse_vue_props(&content, location).unwrap_or_default(),
        ComponentFramework::Svelte => parse_svelte_props(&content, location).unwrap_or_default(),
    };

    Ok(MdxComponent {
        name,
        file_path,
        props: parsed.props,
        has_slot: parsed.has_slot,
        description: parsed.description,
        framework,
        import_source: None,
        named_export: parsed.named_export,
        slot_template: None,
    })
}

/// Parses `code` and registers it with a new resolver that follows imports within the project
fn resolver_for(
    code: String,
    location: Option<Location>,
    tsx: bool,
) -> Result<(PropResolver, usize), String> {
    let mut resolver = PropResolver::new(location.map(|l| l.root));
    let source = SourceModule::parse(code, location.map(|l| l.file.to_path_buf()), tsx)?;
    let m = resolver.add(source);
    Ok((resolver, m))
}

fn astro_has_slot(content: &str) -> bool {
    content.contains("<slot") || content.contains("Astro.slots")
}

/// Reads `interface Props` / `type Props` from an `.astro` file's frontmatter,
/// with defaults from `const { a = 'x' } = Astro.props`
fn parse_astro_props(content: &str, location: Option<Location>) -> Result<ParsedProps, String> {
    let has_slot = astro_has_slot(content);
    let Some(code) = astro_frontmatter(content) else {
        return Ok(ParsedProps {
            has_slot,
            ..Default::default()
        });
    };
    let (mut resolver, m) = resolver_for(code, location, false)?;
    let typed_props = resolver.props_of_named(m, "Props");

    let source = resolver.module(m);
    let destructure = source.module.body.iter().find_map(|item| {
        let ModuleItem::Stmt(Stmt::Decl(Decl::Var(var))) = item else {
            return None;
        };
        var.decls
            .iter()
            .find_map(|decl| match (&decl.name, &decl.init) {
                (Pat::Object(pat), Some(init)) if is_astro_props(init) => Some(pat),
                _ => None,
            })
    });

    // Without a Props type, the destructured names are all we know
    let mut props = match (typed_props, destructure) {
        (Some(props), _) => props,
        (None, Some(pat)) => untyped_props(pat),
        (None, None) => Vec::new(),
    };
    if let Some(pat) = destructure {
        resolver.apply_defaults(m, &mut props, &destructured_defaults(&source, pat));
    }

    Ok(ParsedProps {
        props,
        has_slot,
        description: source.leading_description(),
        ..Default::default()
    })
}

/// `Astro.props`, also when cast (`Astro.props as Props`)
fn is_astro_props(expr: &Expr) -> bool {
    let Expr::Member(member) = unwrap_ts_expr(expr) else {
        return false;
    };
    matches!(member.obj.as_ref(), Expr::Ident(obj) if obj.sym.as_str() == "Astro")
        && matches!(&member.prop, MemberProp::Ident(prop) if prop.sym.as_str() == "props")
}

/// A React component function: its first parameter, and the type from a
/// `const X: FC<Props> = …` annotation when the parameter has none
struct ComponentFn<'a> {
    name: Option<String>,
    span: Span,
    param: Option<&'a Pat>,
    fc_type: Option<&'a TsType>,
}

/// Reads props from the component function in a `.tsx`/`.jsx` file. Prefers the
/// function named after the file, then a default export, then the last one found.
fn parse_react_props(
    content: &str,
    component_name: &str,
    location: Option<Location>,
) -> Result<ParsedProps, String> {
    let (mut resolver, m) = resolver_for(content.to_string(), location, true)?;
    let source = resolver.module(m);
    let named_export = react_named_export(&source.module, component_name);

    let mut candidates: Vec<ComponentFn> = Vec::new();
    let mut default_export: Option<ComponentFn> = None;
    for item in &source.module.body {
        match item {
            ModuleItem::Stmt(Stmt::Decl(Decl::Fn(f)))
            | ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl {
                decl: Decl::Fn(f),
                ..
            })) => candidates.push(ComponentFn {
                name: Some(f.ident.sym.to_string()),
                span: item.span(),
                param: f.function.params.first().map(|p| &p.pat),
                fc_type: None,
            }),
            ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(ExportDefaultDecl {
                decl: DefaultDecl::Fn(f),
                ..
            })) => {
                default_export = Some(ComponentFn {
                    name: f.ident.as_ref().map(|i| i.sym.to_string()),
                    span: item.span(),
                    param: f.function.params.first().map(|p| &p.pat),
                    fc_type: None,
                })
            }
            ModuleItem::Stmt(Stmt::Decl(Decl::Var(var)))
            | ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl {
                decl: Decl::Var(var),
                ..
            })) => {
                for d in &var.decls {
                    let (Pat::Ident(id), Some(Expr::Arrow(arrow))) = (&d.name, d.init.as_deref())
                    else {
                        continue;
                    };
                    let fc_type = id
                        .type_ann
                        .as_ref()
                        .and_then(|ann| match ann.type_ann.as_ref() {
                            TsType::TsTypeRef(r) => r.type_params.as_ref()?.params.first(),
                            _ => None,
                        })
                        .map(|t| t.as_ref());
                    candidates.push(ComponentFn {
                        name: Some(id.id.sym.to_string()),
                        span: item.span(),
                        param: arrow.params.first(),
                        fc_type,
                    });
                }
            }
            _ => {}
        }
    }

    let typed =
        |c: &ComponentFn| c.fc_type.is_some() || c.param.is_some_and(|p| pat_type(p).is_some());
    let component = candidates
        .iter()
        .find(|c| c.name.as_deref() == Some(component_name) && typed(c))
        .or(default_export.as_ref().filter(|c| typed(c)))
        .or_else(|| candidates.iter().rev().find(|c| typed(c)));
    let Some(component) = component else {
        return Ok(ParsedProps {
            named_export,
            ..Default::default()
        });
    };

    let props_type = component
        .param
        .and_then(pat_type)
        .or(component.fc_type)
        .ok_or("No props type")?;
    let mut props = resolver.props_of_type(m, props_type, 0);
    if let Some(Pat::Object(pat)) = component.param {
        resolver.apply_defaults(m, &mut props, &destructured_defaults(&source, pat));
    }

    let has_slot = props.iter().any(|p| p.name == "children");
    props.retain(|p| p.name != "children");

    Ok(ParsedProps {
        props,
        has_slot,
        description: source.doc_before(component.span.lo),
        named_export,
    })
}

/// Whether a React file's component is imported by name: the file has no default
/// export and exports a function, class or variable named after the component
fn react_named_export(module: &Module, component_name: &str) -> bool {
    let is_name = |name: &ModuleExportName| export_name(name) == component_name;
    let mut has_default = false;
    let mut exports_name = false;
    for item in &module.body {
        let ModuleItem::ModuleDecl(decl) = item else {
            continue;
        };
        match decl {
            ModuleDecl::ExportDefaultDecl(_) | ModuleDecl::ExportDefaultExpr(_) => {
                has_default = true
            }
            ModuleDecl::ExportDecl(export) => {
                exports_name |= match &export.decl {
                    Decl::Fn(f) => f.ident.sym == component_name,
                    Decl::Class(c) => c.ident.sym == component_name,
                    Decl::Var(var) => var
                        .decls
                        .iter()
                        .any(|d| matches!(&d.name, Pat::Ident(id) if id.id.sym == component_name)),
                    _ => false,
                }
            }
            ModuleDecl::ExportNamed(named) => {
                for specifier in &named.specifiers {
                    let ExportSpecifier::Named(s) = specifier else {
                        continue;
                    };
                    let exported = s.exported.as_ref().unwrap_or(&s.orig);
                    if matches!(exported, ModuleExportName::Ident(id) if id.sym == "default") {
                        has_default = true;
                    } else if is_name(exported) {
                        exports_name = true;
                    }
                }
            }
            _ => {}
        }
    }
    !has_default && exports_name
}

/// The type annotation on a function parameter
fn pat_type(pat: &Pat) -> Option<&TsType> {
    match pat {
        Pat::Object(o) => o.type_ann.as_ref().map(|t| t.type_ann.as_ref()),
        Pat::Ident(i) => i.type_ann.as_ref().map(|t| t.type_ann.as_ref()),
        _ => None,
    }
}

/// The contents of the `<script>` block in a `.vue` or `.svelte` file whose opening
/// tag's attributes satisfy `prefer`, or the first one if none do
fn extract_script(content: &str, prefer: impl Fn(&str) -> bool) -> Result<String, String> {
    let mut blocks: Vec<(&str, &str)> = Vec::new();
    let mut rest = content;
    while let Some(start) = rest.find("<script") {
        let after_tag = &rest[start + "<script".len()..];
        let tag_end = after_tag.find('>').ok_or("Malformed <script> tag")?;
        let body = &after_tag[tag_end + 1..];
        let body_end = body.find("</script>").ok_or("No closing </script> tag")?;
        blocks.push((&after_tag[..tag_end], &body[..body_end]));
        rest = &body[body_end..];
    }
    blocks
        .iter()
        .find(|(attrs, _)| prefer(attrs))
        .or(blocks.first())
        .map(|(_, body)| body.to_string())
        .ok_or_else(|| "No <script> tag found".to_string())
}

/// Finds `defineProps<T>()`, `withDefaults(defineProps<T>(), { … })`,
/// `const { a = 1 } = defineProps<T>()`, and runtime declarations like
/// `defineProps({ a: String })` or `defineProps(['a'])`, in a Vue `<script setup>`
#[derive(Default)]
struct DefinePropsFinder {
    props_type: Option<TsType>,
    runtime: Option<Expr>,
    defaults: Option<ObjectLit>,
    pattern: Option<ObjectPat>,
}

impl Visit for DefinePropsFinder {
    fn visit_var_declarator(&mut self, node: &VarDeclarator) {
        if let (Pat::Object(pat), Some(Expr::Call(call))) = (&node.name, node.init.as_deref()) {
            if callee_name(call) == Some("defineProps") {
                self.pattern = Some(pat.clone());
            }
        }
        node.visit_children_with(self);
    }

    fn visit_call_expr(&mut self, call: &CallExpr) {
        match callee_name(call) {
            Some("defineProps") => {
                if let Some(params) = &call.type_args {
                    self.props_type = params.params.first().map(|t| (**t).clone());
                } else if let Some(arg) = call.args.first() {
                    self.runtime = Some((*arg.expr).clone());
                }
            }
            Some("withDefaults") => {
                if let Some(Expr::Object(obj)) = call.args.get(1).map(|a| a.expr.as_ref()) {
                    self.defaults = Some(obj.clone());
                }
            }
            _ => {}
        }
        call.visit_children_with(self);
    }
}

fn callee_name(call: &CallExpr) -> Option<&str> {
    match &call.callee {
        Callee::Expr(expr) => match expr.as_ref() {
            Expr::Ident(id) => Some(id.sym.as_str()),
            _ => None,
        },
        _ => None,
    }
}

fn parse_vue_props(content: &str, location: Option<Location>) -> Result<ParsedProps, String> {
    let script = extract_script(content, |attrs| attrs.contains("setup"))?;
    let (mut resolver, m) = resolver_for(script, location, false)?;
    let source = resolver.module(m);

    let mut finder = DefinePropsFinder::default();
    source.module.visit_with(&mut finder);

    let mut props = match (&finder.props_type, &finder.runtime) {
        (Some(ty), _) => resolver.props_of_type(m, ty, 0),
        (None, Some(runtime)) => vue_runtime_props(&source, runtime),
        (None, None) => Vec::new(),
    };
    if let Some(pat) = &finder.pattern {
        resolver.apply_defaults(m, &mut props, &destructured_defaults(&source, pat));
    }
    if let Some(obj) = &finder.defaults {
        resolver.apply_defaults(m, &mut props, &object_literal_values(&source, obj));
    }

    Ok(ParsedProps {
        props,
        has_slot: content.contains("<slot"),
        description: None,
        ..Default::default()
    })
}

/// Props from Vue's runtime declaration: `['a', 'b']`, or an object whose values
/// are a constructor (`String`) or an options object (`{ type: Number, required: true, default: 1 }`)
fn vue_runtime_props(source: &SourceModule, runtime: &Expr) -> Vec<PropInfo> {
    let constructor_kind = |expr: &Expr| match expr {
        Expr::Ident(id) => match id.sym.as_str() {
            "String" => PropKind::String,
            "Number" => PropKind::Number,
            "Boolean" => PropKind::Boolean,
            "Date" => PropKind::Date,
            "Array" => PropKind::Array {
                items: Box::new(PropKind::Unknown),
            },
            _ => PropKind::Unknown,
        },
        _ => PropKind::Unknown,
    };
    let prop = |name: String, kind: PropKind| PropInfo {
        name,
        prop_type: "unknown".to_string(),
        kind,
        is_optional: true,
        default_value: None,
        description: None,
    };

    match unwrap_ts_expr(runtime) {
        Expr::Array(names) => names
            .elems
            .iter()
            .filter_map(|el| match el.as_ref().map(|e| e.expr.as_ref()) {
                Some(Expr::Lit(Lit::Str(s))) => {
                    Some(prop(s.value.to_string_lossy().to_string(), PropKind::Unknown))
                }
                _ => None,
            })
            .collect(),
        Expr::Object(obj) => obj
            .props
            .iter()
            .filter_map(|p| {
                let PropOrSpread::Prop(p) = p else {
                    return None;
                };
                let Prop::KeyValue(kv) = p.as_ref() else {
                    return None;
                };
                let name = match &kv.key {
                    PropName::Ident(id) => id.sym.to_string(),
                    PropName::Str(s) => s.value.to_string_lossy().to_string(),
                    _ => return None,
                };
                let Expr::Object(options) = kv.value.as_ref() else {
                    return Some(prop(name, constructor_kind(&kv.value)));
                };
                let option = |key: &str| {
                    options.props.iter().find_map(|o| match o {
                        PropOrSpread::Prop(o) => match o.as_ref() {
                            Prop::KeyValue(kv)
                                if matches!(&kv.key, PropName::Ident(id) if id.sym.as_str() == key) =>
                            {
                                Some(kv.value.as_ref())
                            }
                            _ => None,
                        },
                        PropOrSpread::Spread(_) => None,
                    })
                };
                let mut info = prop(name, option("type").map_or(PropKind::Unknown, constructor_kind));
                info.is_optional = !matches!(option("required"), Some(Expr::Lit(Lit::Bool(b))) if b.value);
                info.default_value = option("default").and_then(|value| match value {
                    Expr::Lit(Lit::Str(s)) => Some(s.value.to_string_lossy().to_string()),
                    Expr::Lit(_) => Some(source.snippet(value.span()).to_string()),
                    _ => None,
                });
                Some(info)
            })
            .collect(),
        _ => Vec::new(),
    }
}

/// `{ a: 'x', b: 2 }` → `a: x`, `b: 2`, formatted like `destructured_defaults`
fn object_literal_values(source: &SourceModule, obj: &ObjectLit) -> HashMap<String, String> {
    obj.props
        .iter()
        .filter_map(|prop| {
            let PropOrSpread::Prop(prop) = prop else {
                return None;
            };
            let Prop::KeyValue(kv) = prop.as_ref() else {
                return None;
            };
            let PropName::Ident(key) = &kv.key else {
                return None;
            };
            let value = default_text(source, &kv.value);
            Some((key.sym.to_string(), value))
        })
        .collect()
}

/// Reads Svelte 4 `export let name: Type = default` props, or a Svelte 5
/// `let { a = 1 }: Props = $props()` destructure
fn parse_svelte_props(content: &str, location: Option<Location>) -> Result<ParsedProps, String> {
    // Skip the module script (`<script module>`, or `context="module"` in Svelte 4)
    let script = extract_script(content, |attrs| !attrs.contains("module"))?;
    let (mut resolver, m) = resolver_for(script, location, false)?;
    let source = resolver.module(m);

    let mut props = Vec::new();
    for item in &source.module.body {
        match item {
            // Svelte 4
            ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl {
                decl: Decl::Var(var),
                ..
            })) => {
                for d in &var.decls {
                    let Pat::Ident(id) = &d.name else { continue };
                    let ty = id.type_ann.as_ref().map(|t| t.type_ann.as_ref());
                    let is_optional = d.init.is_some() || ty.is_some_and(includes_undefined);
                    props.push(PropInfo {
                        name: id.id.sym.to_string(),
                        prop_type: ty.map_or_else(
                            || "unknown".to_string(),
                            |t| source.snippet(t.span()).to_string(),
                        ),
                        kind: ty.map_or(PropKind::Unknown, |t| resolver.kind_of(m, t, 0)),
                        is_optional,
                        default_value: d
                            .init
                            .as_deref()
                            .map(|e| resolver.resolve_default(m, &default_text(&source, e))),
                        description: source.doc_before(item.span().lo),
                    });
                }
            }
            // Svelte 5
            ModuleItem::Stmt(Stmt::Decl(Decl::Var(var))) => {
                for d in &var.decls {
                    let (Pat::Object(pat), Some(Expr::Call(call))) =
                        (&d.name, d.init.as_deref().map(unwrap_ts_expr))
                    else {
                        continue;
                    };
                    if callee_name(call) != Some("$props") {
                        continue;
                    }
                    props = match pat.type_ann.as_ref() {
                        Some(ty) => resolver.props_of_type(m, &ty.type_ann, 0),
                        None => untyped_props(pat),
                    };
                    resolver.apply_defaults(m, &mut props, &destructured_defaults(&source, pat));
                }
            }
            _ => {}
        }
    }

    let has_slot = content.contains("<slot") || props.iter().any(|p| p.name == "children");
    props.retain(|p| p.name != "children");

    Ok(ParsedProps {
        props,
        has_slot,
        description: None,
        ..Default::default()
    })
}

fn includes_undefined(ty: &TsType) -> bool {
    match ty {
        TsType::TsKeywordType(k) => k.kind == TsKeywordTypeKind::TsUndefinedKeyword,
        TsType::TsUnionOrIntersectionType(TsUnionOrIntersectionType::TsUnionType(u)) => {
            u.types.iter().any(|t| includes_undefined(t))
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::Site;
    use tempfile::TempDir;

    /// Each prop's name and whether it's optional
    fn names(props: &[PropInfo]) -> Vec<(&str, bool)> {
        props
            .iter()
            .map(|p| (p.name.as_str(), p.is_optional))
            .collect()
    }

    /// A component's source, its props as `names` gives them, and whether it
    /// has a slot. Framework patterns that `test-data/mdx-components/handwritten`
    /// covers (through `fixtures_match_the_snapshot`) aren't repeated here
    type Case = (&'static str, &'static [(&'static str, bool)], bool);

    #[test]
    fn reads_astro_props_and_slots() {
        let cases: [Case; 3] = [
            (
                "---\ninterface Props {\n  title: string;\n  type?: 'warning' | 'info';\n  isOpen: boolean;\n  count?: number;\n}\n---\n<div />",
                &[("title", false), ("type", true), ("isOpen", false), ("count", true)],
                false,
            ),
            // Without frontmatter there are no props, but there can be a slot
            ("<div><slot /></div>", &[], true),
            (
                "---\nconst hasIcon = Astro.slots.has('icon')\n---\n<div />",
                &[],
                true,
            ),
        ];
        for (source, props, has_slot) in cases {
            let parsed = parse_astro_props(source, None).unwrap();
            assert_eq!(names(&parsed.props), props, "{source:?}");
            assert_eq!(parsed.has_slot, has_slot, "{source:?}");
        }
    }

    /// Defaults come from destructuring `Astro.props`, also when it's cast.
    /// Without a `Props` type, the destructured names are the props, each
    /// optional and of the kind of its default
    #[test]
    fn reads_astro_defaults_and_untyped_props() {
        let literals = |values: &[&str]| PropKind::Literals {
            values: values.iter().map(|v| v.to_string()).collect(),
        };
        let cases = [
            (
                "interface Props { kind?: 'a' | 'b' }\nconst { kind = 'a' } = Astro.props as Props",
                vec![("kind", literals(&["a", "b"]), Some("a"))],
            ),
            (
                "const { id, label = 'Hi', count = 3, open = false, ...rest } = Astro.props",
                vec![
                    ("id", PropKind::Unknown, None),
                    ("label", PropKind::String, Some("Hi")),
                    ("count", PropKind::Number, Some("3")),
                    ("open", PropKind::Boolean, Some("false")),
                ],
            ),
            // A renamed prop keeps its own name
            (
                "const { title: heading = 'x', plain: other } = Astro.props",
                vec![
                    ("title", PropKind::String, Some("x")),
                    ("plain", PropKind::Unknown, None),
                ],
            ),
        ];
        for (code, expected) in cases {
            let props = parse_astro_props(&format!("---\n{code}\n---\n"), None)
                .unwrap()
                .props;
            let actual: Vec<_> = props
                .iter()
                .map(|p| (p.name.as_str(), p.kind.clone(), p.default_value.as_deref()))
                .collect();
            assert_eq!(actual, expected, "{code}");
            assert!(props.iter().all(|p| p.is_optional), "{code}");
        }
    }

    #[test]
    fn reads_react_props_and_children() {
        let cases: [Case; 5] = [
            (
                "function Button({ variant, size }: { variant: 'primary' | 'secondary', size?: number }) {\n  return <button>{variant}</button>\n}",
                &[("variant", false), ("size", true)],
                false,
            ),
            (
                "const Button = ({ message, type }: { message: string, type?: 'info' | 'warning' }) => {\n  return <div className={type}>{message}</div>\n}",
                &[("message", false), ("type", true)],
                false,
            ),
            // `children` is the slot, not a prop to fill in
            (
                "import type { PropsWithChildren } from 'react'\nexport default function Button({ type }: PropsWithChildren<{ type: 'note' | 'tip' }>) {\n  return null\n}",
                &[("type", false)],
                true,
            ),
            // The function named after the file wins over a helper after it
            (
                "export function Button({ label }: { label: string }) {\n  return null\n}\nfunction format({ date }: { date: Date }) {\n  return ''\n}",
                &[("label", false)],
                false,
            ),
            // Then the default export
            (
                "export default function ({ title }: { title: string }) {\n  return null\n}\nfunction format({ date }: { date: Date }) {\n  return ''\n}",
                &[("title", false)],
                false,
            ),
        ];
        for (source, props, has_slot) in cases {
            let parsed = parse_react_props(source, "Button", None).unwrap();
            assert_eq!(names(&parsed.props), props, "{source:?}");
            assert_eq!(parsed.has_slot, has_slot, "{source:?}");
        }
    }

    #[test]
    fn reads_vue_props_and_slots() {
        let cases: [Case; 3] = [
            (
                "<script setup lang=\"ts\">\nconst props = defineProps<{\n  variant: 'info' | 'warning'\n  message: string\n  count?: number\n}>()\n</script>\n\n<template>\n  <div>{{ message }}</div>\n</template>\n",
                &[("variant", false), ("message", false), ("count", true)],
                false,
            ),
            (
                "<script setup lang=\"ts\">\ndefineProps<{ title: string }>()\n</script>\n\n<template>\n  <div><slot /></div>\n</template>\n",
                &[("title", false)],
                true,
            ),
            // A script without `defineProps`
            (
                "<script setup lang=\"ts\">\nconst message = ref('hello')\n</script>\n\n<template>\n  <div>{{ message }}</div>\n</template>\n",
                &[],
                false,
            ),
        ];
        for (source, props, has_slot) in cases {
            let parsed = parse_vue_props(source, None).unwrap();
            assert_eq!(names(&parsed.props), props, "{source:?}");
            assert_eq!(parsed.has_slot, has_slot, "{source:?}");
        }
    }

    #[test]
    fn reads_svelte_props_and_slots() {
        let cases: [Case; 4] = [
            // A prop is optional when it has a default or its type allows `undefined`
            (
                "<script lang=\"ts\">\n  export let variant: 'info' | 'warning'\n  export let message: string\n  export let maybe: string | undefined\n  export let withDefault: number = 42\n</script>\n\n<div>{message}</div>\n",
                &[("variant", false), ("message", false), ("maybe", true), ("withDefault", true)],
                false,
            ),
            (
                "<script lang=\"ts\">\n  export let title: string\n</script>\n\n<div>\n  <h1>{title}</h1>\n  <slot />\n</div>\n",
                &[("title", false)],
                true,
            ),
            // A script without `export let`
            (
                "<script lang=\"ts\">\n  let message = 'hello'\n</script>\n\n<div>{message}</div>\n",
                &[],
                false,
            ),
            // An `export let` without a type is still a prop
            ("<script>\n  export let message\n</script>\n", &[("message", false)], false),
        ];
        for (source, props, has_slot) in cases {
            let parsed = parse_svelte_props(source, None).unwrap();
            assert_eq!(names(&parsed.props), props, "{source:?}");
            assert_eq!(parsed.has_slot, has_slot, "{source:?}");
        }
    }

    #[test]
    fn react_components_exported_by_name() {
        let named = |code: &str| parse_react_props(code, "Alert", None).unwrap().named_export;
        assert!(named("export function Alert({ a }: { a: string }) {}"));
        assert!(named("export const Alert = ({ a }: { a: string }) => null"));
        assert!(named("function Alert() {}\nexport { Alert }"));
        assert!(!named(
            "export default function Alert({ a }: { a: string }) {}"
        ));
        assert!(!named("function Alert() {}\nexport default Alert"));
        assert!(!named("function Alert() {}\nexport { Alert as default }"));
        // The default export wins when there's both
        assert!(!named("export function Alert() {}\nexport default Alert"));
        assert!(!named("export function Other() {}"));
    }

    /// `defineProps({ a: String })`, `{ type, required, default }` options, or
    /// a list of names
    #[test]
    fn reads_vue_runtime_props() {
        let code = r#"
<script setup>
defineProps({
  title: String,
  count: { type: Number, required: true },
  url: { type: String, default: '/kestra.yml' },
  open: { type: Boolean, default: false },
})
</script>
"#;
        let props = parse_vue_props(code, None).unwrap().props;
        let read: Vec<_> = props
            .iter()
            .map(|p| {
                let default = p.default_value.as_deref();
                (p.name.as_str(), p.kind.clone(), p.is_optional, default)
            })
            .collect();
        assert_eq!(
            read,
            [
                ("title", PropKind::String, true, None),
                ("count", PropKind::Number, false, None),
                ("url", PropKind::String, true, Some("/kestra.yml")),
                ("open", PropKind::Boolean, true, Some("false")),
            ]
        );

        let code = "<script setup>\ndefineProps(['a', 'b'])\n</script>";
        let props = parse_vue_props(code, None).unwrap().props;
        assert_eq!(names(&props), [("a", true), ("b", true)]);
    }

    #[test]
    fn vue_reads_props_from_the_setup_script() {
        let code = r#"
<script lang="ts">
export default { name: 'Card' }
</script>
<script setup lang="ts">
defineProps<{ title: string }>()
</script>
"#;
        let props = parse_vue_props(code, None).unwrap().props;
        assert_eq!(names(&props), [("title", false)]);
    }

    #[test]
    fn svelte_skips_the_module_script() {
        let code = r#"
<script module lang="ts">
  export const shared = 1
</script>
<script lang="ts">
  let { label }: { label: string } = $props()
</script>
"#;
        let props = parse_svelte_props(code, None).unwrap().props;
        assert_eq!(names(&props), [("label", false)]);
    }

    /// `scan` still lists a component it can't read, without props
    #[test]
    fn reports_why_it_cannot_read_a_component() {
        let parse = |framework: &ComponentFramework, source: &str| match framework {
            ComponentFramework::Astro => parse_astro_props(source, None),
            ComponentFramework::React => parse_react_props(source, "Button", None),
            ComponentFramework::Vue => parse_vue_props(source, None),
            ComponentFramework::Svelte => parse_svelte_props(source, None),
        };
        let cases = [
            (
                ComponentFramework::React,
                "this is not valid typescript code at all!",
                "Failed to parse TypeScript",
            ),
            (
                ComponentFramework::Vue,
                "<template>\n  <div />\n</template>\n",
                "No <script> tag found",
            ),
            (
                ComponentFramework::Vue,
                "<script setup lang=\"ts\">\ndefineProps<{\n  this is not valid typescript\n}>()\n</script>\n",
                "Failed to parse TypeScript",
            ),
            (
                ComponentFramework::Vue,
                "<script setup>\ndefineProps(['a'])\n",
                "No closing </script> tag",
            ),
            (
                ComponentFramework::Svelte,
                "<div>Simple markup</div>\n",
                "No <script> tag found",
            ),
        ];
        for (framework, source, expected) in cases {
            let Err(error) = parse(&framework, source) else {
                panic!("{source:?} read");
            };
            // Not the parser's detail after the colon, which is SWC's
            let summary = error.split_once(": ").map_or(error.as_str(), |(s, _)| s);
            assert_eq!(summary, expected, "{source:?}");
        }
    }

    #[test]
    fn scan_reads_each_framework_and_skips_other_files() {
        let mdx = "src/components/mdx";
        let site = Site::new("")
            .file(
                &format!("{mdx}/Alert.astro"),
                "---\ninterface Props {\n  message: string;\n  variant?: 'primary' | 'secondary';\n}\n---\n<div class=\"alert\">\n  <slot />\n</div>",
            )
            .file(
                &format!("{mdx}/Button.tsx"),
                "export default function Button({ label }: { label: string }) {\n  return <button>{label}</button>\n}\n",
            )
            .file(
                &format!("{mdx}/Card.vue"),
                "<script setup lang=\"ts\">\ndefineProps<{ title: string }>()\n</script>\n\n<template>\n  <div>{{ title }}</div>\n</template>\n",
            )
            .file(
                &format!("{mdx}/nested/Counter.svelte"),
                "<script lang=\"ts\">\n  export let count: number\n</script>\n\n<div>{count}</div>\n",
            )
            .file(&format!("{mdx}/index.astro"), "---\n---\n<div />")
            .file(&format!("{mdx}/notes.md"), "# Notes\n");

        let mut components: Vec<_> = scan(&site.root(), mdx)
            .into_iter()
            .map(|c| {
                let props: Vec<_> = c
                    .props
                    .iter()
                    .map(|p| (p.name.clone(), p.is_optional))
                    .collect();
                (
                    c.name,
                    format!("{:?}", c.framework),
                    c.file_path,
                    props,
                    c.has_slot,
                )
            })
            .collect();
        components.sort();
        let prop = |name: &str, optional| (name.to_string(), optional);
        assert_eq!(
            components,
            [
                (
                    "Alert".to_string(),
                    "Astro".to_string(),
                    format!("{mdx}/Alert.astro"),
                    vec![prop("message", false), prop("variant", true)],
                    true,
                ),
                (
                    "Button".to_string(),
                    "React".to_string(),
                    format!("{mdx}/Button.tsx"),
                    vec![prop("label", false)],
                    false,
                ),
                (
                    "Card".to_string(),
                    "Vue".to_string(),
                    format!("{mdx}/Card.vue"),
                    vec![prop("title", false)],
                    false,
                ),
                (
                    "Counter".to_string(),
                    "Svelte".to_string(),
                    format!("{mdx}/nested/Counter.svelte"),
                    vec![prop("count", false)],
                    false,
                ),
            ]
        );
    }

    /// Neither a folder outside the project nor a link out of it is read
    #[test]
    fn scan_reads_nothing_outside_the_project() {
        let temp = TempDir::new().unwrap();
        let project = temp.path().join("project");
        let outside = temp.path().join("outside");
        fs::create_dir_all(project.join("src/components/mdx")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(
            outside.join("Secret.astro"),
            "---\ninterface Props { a: string }\n---\n",
        )
        .unwrap();

        assert_eq!(scan(&project, "../outside").len(), 0);

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(
                outside.join("Secret.astro"),
                project.join("src/components/mdx/Secret.astro"),
            )
            .unwrap();
            assert_eq!(scan(&project, "src/components/mdx").len(), 0);
        }
    }
}

/// Runs the scanner over the real-world components in `test-data/mdx-components`
#[cfg(test)]
mod fixture_tests {
    use super::*;
    use std::path::PathBuf;

    fn fixtures() -> PathBuf {
        crate::test_support::test_data().join("mdx-components")
    }

    fn scan_fixture(root: &str, dir: &str) -> Vec<MdxComponent> {
        let root = fixtures().join(root);
        scan(&root, dir)
    }

    fn prop<'a>(components: &'a [MdxComponent], component: &str, prop: &str) -> &'a PropInfo {
        components
            .iter()
            .find(|c| c.name == component)
            .unwrap_or_else(|| panic!("no component {component}"))
            .props
            .iter()
            .find(|p| p.name == prop)
            .unwrap_or_else(|| panic!("no prop {component}.{prop}"))
    }

    /// The handwritten components, which cover each prop kind and framework pattern
    #[test]
    fn reads_handwritten_components() {
        let components = scan_fixture("handwritten", ".");

        assert_eq!(
            prop(&components, "Pricing", "plan").kind,
            PropKind::Literals {
                values: ["starter", "team", "enterprise"].map(String::from).to_vec()
            }
        );
        assert_eq!(prop(&components, "Figure", "image").kind, PropKind::Image);
        assert_eq!(
            prop(&components, "Figure", "related").kind,
            PropKind::CollectionEntry {
                collection: "articles".to_string()
            }
        );
        assert_eq!(
            prop(&components, "Poll", "layout").default_value.as_deref(),
            Some("list")
        );
        assert_eq!(
            prop(&components, "Rating", "max").default_value.as_deref(),
            Some("5")
        );
        // An enum member default is shown as its value
        assert_eq!(
            prop(&components, "Timeline", "orientation")
                .default_value
                .as_deref(),
            Some("vertical")
        );
        assert_eq!(
            prop(&components, "Timeline", "orientation").kind,
            PropKind::Literals {
                values: ["vertical", "horizontal"].map(String::from).to_vec()
            }
        );
        assert_eq!(
            prop(&components, "Event", "tracks").kind,
            PropKind::Array {
                items: Box::new(PropKind::Literals {
                    values: ["design", "engineering", "writing"]
                        .map(String::from)
                        .to_vec()
                })
            }
        );
    }

    /// What every component in every fixture folder reads as is kept in
    /// `test-data/mdx-components/components.txt`, so a change in what the
    /// parser reads from real components shows up as a diff. Each folder is
    /// scanned as its own project, so imports resolve within it. After a
    /// deliberate change, regenerate it with `UPDATE_SNAPSHOTS=1` and review
    /// the diff.
    #[test]
    fn fixtures_match_the_snapshot() {
        let mut dirs: Vec<_> = fs::read_dir(fixtures())
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.is_dir() && !p.file_name().unwrap().to_string_lossy().starts_with('.'))
            .collect();
        dirs.sort();
        let mut out = String::from(
            "# What the component builder reads from each component here. Checked by\n\
             # `fixtures_match_the_snapshot` in `src-tauri/src/mdx_components/mod.rs`.\n",
        );
        for dir in dirs {
            out.push_str(&format!(
                "\n=== {}\n",
                dir.file_name().unwrap().to_string_lossy()
            ));
            out.push_str(&describe(&scan(&dir, ".")));
        }
        crate::test_support::check_snapshot(&fixtures().join("components.txt"), out);
    }

    /// One line per component, then one per prop
    fn describe(components: &[MdxComponent]) -> String {
        let mut components: Vec<_> = components.iter().collect();
        components.sort_by(|a, b| (&a.name, &a.file_path).cmp(&(&b.name, &b.file_path)));
        let mut out = String::new();
        for c in components {
            out.push_str(&format!(
                "{} ({}){}{}\n",
                c.name,
                c.file_path,
                if c.has_slot { " [slot]" } else { "" },
                c.description
                    .as_ref()
                    .map(|d| format!("  — {d}"))
                    .unwrap_or_default()
            ));
            for p in &c.props {
                let kind = match &p.kind {
                    PropKind::Literals { values } if values.len() > 6 => {
                        format!("literals({} values)", values.len())
                    }
                    other => format!("{other:?}"),
                };
                out.push_str(&format!(
                    "    {}{}: {}  →  {}{}{}\n",
                    p.name,
                    if p.is_optional { "?" } else { "" },
                    p.prop_type,
                    kind,
                    p.default_value
                        .as_ref()
                        .map(|d| format!("  = {d}"))
                        .unwrap_or_default(),
                    p.description
                        .as_ref()
                        .map(|d| format!("  // {d}"))
                        .unwrap_or_default()
                ));
            }
        }
        out
    }

    #[test]
    fn reads_dannyis_components() {
        let components = scan_fixture("dannyis", ".");

        let spacer = prop(&components, "Spacer", "size");
        assert!(matches!(&spacer.kind, PropKind::Literals { values } if values.len() == 9));
        assert_eq!(spacer.default_value.as_deref(), Some("m"));
        assert_eq!(prop(&components, "Grid", "columns").kind, PropKind::Number);
        assert_eq!(
            prop(&components, "Grid", "columns")
                .default_value
                .as_deref(),
            Some("2")
        );
        assert_eq!(
            prop(&components, "ColorSwatch", "color")
                .description
                .as_deref(),
            Some("CSS color value or variable")
        );
        assert_eq!(
            prop(&components, "ContentCard", "item")
                .description
                .as_deref(),
            Some("`\"collection/id\"`, e.g. `\"articles/my-article-slug\"`")
        );
    }

    #[test]
    fn reads_starlight_components_through_imports() {
        let components = scan_fixture("starlight", "user-components");

        let aside_type = prop(&components, "Aside", "type");
        assert_eq!(
            aside_type.kind,
            PropKind::Literals {
                values: ["note", "tip", "caution", "danger"]
                    .map(String::from)
                    .to_vec()
            }
        );
        assert_eq!(aside_type.default_value.as_deref(), Some("note"));
        assert!(
            matches!(&prop(&components, "Icon", "name").kind, PropKind::Literals { values } if values.len() > 200)
        );
        assert_eq!(
            prop(&components, "LinkButton", "href").kind,
            PropKind::String
        );
    }
}
