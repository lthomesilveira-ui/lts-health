import {createMealVisionHandler} from './handler.mjs';

Deno.serve(createMealVisionHandler({
  getEnv: (name: string) => Deno.env.get(name),
  request: fetch,
  report: (code: string) => console.info('meal.vision.' + code)
}));
