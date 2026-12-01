use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

pub const RESOURCES: [&str; 5] = ["tasks", "projects", "configuration", "user-management", "administration"];
pub const ACTIONS: [&str; 4] = ["create", "read", "update", "delete"];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct Status { pub id: String, pub label: String, pub color: String, pub marker: String, #[serde(default)] pub completed: bool }
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct Priority { pub code: String, pub label: String, pub border_width: f64 }
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct Role { pub id: String, pub label: String, pub groups: Vec<String>, pub permissions: Vec<String> }
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct Settings { pub version: i64, pub statuses: Vec<Status>, pub priorities: Vec<Priority>, pub roles: Vec<Role>, pub border_color: String }
/// The settings every signed-in user needs to show tasks; the roles and their grants stay with the configuration readers.
#[derive(Clone, Debug, Serialize, PartialEq, ToSchema)]
pub struct Workflow { pub version: i64, pub statuses: Vec<Status>, pub priorities: Vec<Priority>, pub border_color: String }

pub fn permissions() -> Vec<String> { RESOURCES.iter().flat_map(|resource| ACTIONS.iter().map(move |action| format!("{resource}.{action}"))).collect() }
impl Default for Settings {
    fn default() -> Self {
        let statuses = [
            ("open", "Open", "#ffffff", "⬜", false), ("planned", "Planned", "#cfc9cb", "📄", false),
            ("in_work", "In Work", "#cfe7c7", "⏳", false), ("merged", "Merged", "#7cbd6b", "🔀", false),
            ("staged", "Staged", "#589f55", "🧪", false), ("deployed", "Deployed", "#2d772f", "✅", true),
            ("waiting", "Waiting", "#f6d9a2", "⏸", false), ("dropped", "Dropped", "#da514c", "❌", true),
        ].into_iter().map(|(id,label,color,marker,completed)| Status{id:id.into(),label:label.into(),color:color.into(),marker:marker.into(),completed}).collect();
        let priorities = [("H","High",3.0),("M","Medium",2.0),("L","Low",1.0)].into_iter().map(|(code,label,border_width)| Priority{code:code.into(),label:label.into(),border_width}).collect();
        let read: Vec<String> = ["tasks.read","projects.read","user-management.read"].map(str::to_owned).into();
        let mut developer = read.clone(); developer.extend(["tasks.create","tasks.update","tasks.delete"].map(str::to_owned));
        let mut manager = developer.clone(); manager.extend(["projects.create","projects.update","user-management.update"].map(str::to_owned));
        let roles = vec![
            Role{id:"reader".into(),label:"Viewer".into(),groups:vec!["todo-reader".into(),"todo-viewer".into()],permissions:read},
            Role{id:"editor".into(),label:"Developer".into(),groups:vec!["todo-editor".into(),"todo-developer".into()],permissions:developer},
            Role{id:"manager".into(),label:"Project Manager".into(),groups:vec!["todo-manager".into()],permissions:manager},
            Role{id:"admin".into(),label:"Administrator".into(),groups:vec!["todo-admin".into()],permissions:permissions()},
        ];
        Self{version:1,statuses,priorities,roles,border_color:"#bdb8ba".into()}
    }
}
impl Settings {
    pub fn workflow(&self) -> Workflow { Workflow { version: self.version, statuses: self.statuses.clone(), priorities: self.priorities.clone(), border_color: self.border_color.clone() } }
    pub fn status(&self, id: &str) -> Option<&Status> { self.statuses.iter().find(|status|status.id==id).or_else(||if id=="done"{self.statuses.iter().find(|status|status.id=="deployed")}else{None}) }
    pub fn valid(&self) -> std::result::Result<(), String> {
        fn unique(values: impl Iterator<Item=String>) -> bool { let mut seen=std::collections::HashSet::new(); values.into_iter().all(|value|seen.insert(value)) }
        fn identifier(value:&str)->bool { !value.is_empty() && value.len()<=64 && value.bytes().all(|c|c.is_ascii_alphanumeric() || c==b'_' || c==b'-') }
        fn color(value:&str)->bool { value.len()==7 && value.starts_with('#') && value[1..].bytes().all(|c|c.is_ascii_hexdigit()) }
        fn label(value:&str)->bool { value.len()<=128 && !value.chars().any(char::is_control) }
        if self.statuses.is_empty() || self.statuses.len()>64 || !unique(self.statuses.iter().map(|v|v.id.clone())) || self.statuses.iter().any(|v|!identifier(&v.id) || v.label.trim().is_empty() || !label(&v.label) || !color(&v.color) || v.marker.trim().is_empty() || v.marker.chars().any(|c|c.is_whitespace() || c.is_control()) || v.marker.chars().count()>4) || !unique(self.statuses.iter().map(|v|v.marker.clone())) { return Err("Statuses require unique IDs and Markdown markers, labels and hexadecimal colors.".into()); }
        if self.priorities.is_empty() || self.priorities.len()>62 || !unique(self.priorities.iter().map(|v|v.code.clone())) || self.priorities.iter().any(|v|v.code.len()!=1 || !v.code.bytes().all(|c|c.is_ascii_alphanumeric()) || !label(&v.label) || !v.border_width.is_finite() || v.border_width<0.0 || v.border_width>8.0) { return Err("Priorities require unique single letters or digits and border widths between zero and eight.".into()); }
        let available=permissions();
        if self.roles.is_empty() || self.roles.len()>64 || !unique(self.roles.iter().map(|v|v.id.clone())) || self.roles.iter().any(|v|!identifier(&v.id) || v.label.trim().is_empty() || !label(&v.label) || v.groups.iter().any(|g|g.is_empty() || !label(g)) || !unique(v.groups.iter().cloned()) || !unique(v.permissions.iter().cloned()) || v.permissions.iter().any(|p|!available.contains(p))) { return Err("Roles require unique IDs, labels, identity-provider groups and supported CRUD permissions.".into()); }
        if !color(&self.border_color) { return Err("The border color requires a hexadecimal color.".into()); }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn explicit_done_status_takes_precedence_over_legacy_alias() {
        let mut settings=Settings::default();
        assert_eq!(settings.status("done").unwrap().id,"deployed");
        settings.statuses.push(Status{id:"done".into(),label:"Done locally".into(),color:"#ffffff".into(),marker:"D".into(),completed:false});
        assert!(settings.valid().is_ok());
        assert_eq!(settings.status("done").unwrap().label,"Done locally");
        assert!(!settings.status("done").unwrap().completed);
    }
    #[test] fn configurable_workflow_accepts_defaults_and_rejects_unsafe_values() {
        let mut settings=Settings::default(); assert!(settings.valid().is_ok()); assert_eq!(settings.statuses.len(),8);
        assert!(settings.status("done").unwrap().completed);
        settings.priorities.push(Priority{code:"1".into(),label:"Urgent".into(),border_width:4.0}); assert!(settings.valid().is_ok());
        settings.roles[0].permissions.push("configuration.execute".into()); assert!(settings.valid().is_err());
        settings.roles[0].permissions.pop(); settings.statuses[0].color="url(https://example.org)".into(); assert!(settings.valid().is_err());
    }
}
