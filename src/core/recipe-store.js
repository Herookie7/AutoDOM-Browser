(function (root, factory) {
  const storage =
    typeof module === 'object' && module.exports
      ? require('./storage-adapter')
      : root.__AutoDomStorage;
  const api = factory(storage);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomRecipeStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (storage) {
  'use strict';

  const RECIPE_FORMAT = 'autodom-recipe';
  const RECIPE_VERSION = 1;

  class RecipeStore {
    constructor(filePathOrAdapter) {
      this.adapter = storage.resolveAdapter(filePathOrAdapter, 'autodom_recipes_v1');
      this.recipes = new Map();
      this.load();
    }

    load() {
      const parsed = this.adapter.read();
      if (parsed && Array.isArray(parsed.recipes)) {
        for (const r of parsed.recipes) {
          if (r && r.id && r.name) {
            this.recipes.set(r.id, r);
          }
        }
      }
    }

    save() {
      this.adapter.write({ version: RECIPE_VERSION, recipes: Array.from(this.recipes.values()) });
    }

    listRecipes() {
      return Array.from(this.recipes.values())
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
        .map((r) => ({ ...r }));
    }

    saveRecipe(input) {
      if (!input || !String(input.name || '').trim()) {
        throw new Error('Recipe name is required');
      }
      if (!String(input.script || '').trim()) {
        throw new Error('Recipe script cannot be empty');
      }

      const now = new Date().toISOString();
      const existing = input.id && this.recipes.get(input.id);
      const id = existing ? existing.id : storage.generateId();
      const recipe = {
        format: RECIPE_FORMAT,
        version: RECIPE_VERSION,
        id,
        name: String(input.name).trim(),
        description: String(input.description || '').trim(),
        urlPattern: String(input.urlPattern || '*').trim(),
        scopeMode: input.scopeMode === 'origin_path' ? 'origin_path' : 'origin',
        submitGuard: input.submitGuard !== false,
        errorMode: input.errorMode === 'pause' ? 'pause' : 'continue',
        persistent: Boolean(input.persistent),
        script: String(input.script),
        rawData: String(input.rawData || ''),
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
      };

      this.recipes.set(id, recipe);
      this.save();
      return { ...recipe };
    }

    deleteRecipe(id) {
      const deleted = this.recipes.delete(id);
      if (deleted) this.save();
      return deleted;
    }

    exportRecipeJson(recipeOrId) {
      const recipe = typeof recipeOrId === 'string' ? this.recipes.get(recipeOrId) : recipeOrId;
      if (!recipe) throw new Error('Recipe not found');
      const clean = {
        format: RECIPE_FORMAT,
        version: RECIPE_VERSION,
        name: recipe.name,
        description: recipe.description || '',
        urlPattern: recipe.urlPattern || '*',
        scopeMode: recipe.scopeMode || 'origin',
        submitGuard: recipe.submitGuard !== false,
        errorMode: recipe.errorMode || 'continue',
        persistent: Boolean(recipe.persistent),
        script: recipe.script,
        rawData: recipe.rawData || '',
        exportedAt: new Date().toISOString(),
      };
      return JSON.stringify(clean, null, 2);
    }

    importRecipeJson(jsonString) {
      let parsed;
      try {
        parsed = JSON.parse(String(jsonString));
      } catch (err) {
        throw new Error(`Invalid .autodom.json file: ${err.message}`);
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid recipe JSON object');
      }
      if (parsed.format && parsed.format !== RECIPE_FORMAT) {
        throw new Error(`Unsupported recipe format "${parsed.format}"`);
      }
      if (!parsed.name || !parsed.script) {
        throw new Error('Recipe must include "name" and "script" fields');
      }
      return this.saveRecipe({
        name: parsed.name,
        description: parsed.description,
        urlPattern: parsed.urlPattern,
        scopeMode: parsed.scopeMode,
        submitGuard: parsed.submitGuard,
        errorMode: parsed.errorMode,
        persistent: parsed.persistent,
        script: parsed.script,
        rawData: parsed.rawData,
      });
    }
  }

  return {
    RecipeStore,
    RECIPE_FORMAT,
    RECIPE_VERSION,
  };
});
