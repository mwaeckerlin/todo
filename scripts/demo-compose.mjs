// Turns the resolved Compose configuration of the checkout into the configuration of a demo project.
// `images` maps each built service to the image reference the demo runs instead of the checkout's own tag;
// scripts/capture-screenshots.mjs passes the private references it built.
export function demoCompose(configuration, { projectName, owner, images }) {
  const imageNames = {};
  for (const [name, service] of Object.entries(configuration.services)) {
    if (!service.build) continue;
    if (images && !images[name]) throw new Error(`No image reference is given for the built service ${name}.`);
    service.image = images ? images[name] : service.image ?? `${configuration.name}-${name}`;
    imageNames[name] = service.image;
    delete service.build;
  }
  configuration.name = projectName;
  for (const group of ['volumes', 'networks']) for (const [name, resource] of Object.entries(configuration[group] ?? {})) {
    if (resource.external) throw new Error('The local demo requires its own networks and data volumes.');
    resource.name = `${projectName}_${name}`;
    if (owner) resource.labels = { ...resource.labels, 'claude.machine-run': owner };
  }
  if (owner) for (const service of Object.values(configuration.services)) service.labels = { ...service.labels, 'claude.machine-run': owner };
  return imageNames;
}
