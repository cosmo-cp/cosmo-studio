import type { SkillService } from 'core/services/SkillService';

// Refresh the agent's available skills each turn, including instructions and resource locations.
export async function buildAgentSkillInstructions(
    skillService: SkillService,
    selectedNames?: string[],
): Promise<string | undefined> {
    const skills = await skillService.getAllSkills();
    const selected =
        selectedNames === undefined
            ? skills
            : skills.filter((skill) => {
                  return selectedNames.includes(skill.name);
              });
    if (selected.length === 0) return undefined;
    return [
        'The following skills are available. Apply them when relevant to the request.',
        ...selected.map((skill) => {
            return [
                `## Skill: ${skill.name}`,
                `Description: ${skill.description}`,
                `Skill directory: ${skill.path}`,
                skill.content,
            ].join('\n');
        }),
    ].join('\n\n');
}
