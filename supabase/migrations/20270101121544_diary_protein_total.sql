-- Accept a declared protein total without attributing macros to individual foods.
-- Keep normal item and serving validation and the immutable reversal model.
alter table public.health_meal_diary
  drop constraint meal_diary_payload,
  add constraint meal_diary_payload check (
    jsonb_typeof(items)='array' and octet_length(items::text)<=65536 and
    case when kind='meal' then jsonb_array_length(items) between 1 and 40 and
      case when jsonb_path_exists(items, '$[*] ? (exists(@.mealMacrosOnly) || exists(@.mealProtein))') then
        coalesce(jsonb_typeof(items->0->'mealProtein')='number' and
          (items->0->>'mealProtein')::numeric between 0 and 10000 and
          not jsonb_path_exists(items, '$[1 to last] ? (exists(@.mealProtein))') and
          not jsonb_path_exists(items, '$[*] ? (@.type() != "object" || !exists(@.food) || @.food.type() != "string" || ((!exists(@.grams) || @.grams.type() != "number" || @.grams <= 0 || @.grams > 10000) && (!exists(@.unitOnly) || @.unitOnly != true || !exists(@.unitCount) || @.unitCount.type() != "number" || @.unitCount <= 0 || @.unitCount > 10000 || !exists(@.unitLabel) || @.unitLabel.type() != "string" || @.unitLabel == "")) || !exists(@.kcal) || @.kcal.type() != "number" || @.kcal < 0 || @.kcal > 20000)') and
          not jsonb_path_exists(items, '$[*] ? (!exists(@.mealMacrosOnly) || @.mealMacrosOnly.type() != "boolean" || @.mealMacrosOnly != true || !exists(@.protein) || @.protein.type() != "null" || !exists(@.carbs) || @.carbs.type() != "null" || !exists(@.fat) || @.fat.type() != "null")'), false)
      else not jsonb_path_exists(items, '$[*] ? (@.type() != "object" || !exists(@.food) || @.food.type() != "string" || ((!exists(@.grams) || @.grams.type() != "number" || @.grams <= 0 || @.grams > 10000) && (!exists(@.unitOnly) || @.unitOnly != true || !exists(@.unitCount) || @.unitCount.type() != "number" || @.unitCount <= 0 || @.unitCount > 10000 || !exists(@.unitLabel) || @.unitLabel.type() != "string" || @.unitLabel == "")) || !exists(@.kcal) || @.kcal.type() != "number" || @.kcal < 0 || @.kcal > 20000 || !exists(@.protein) || @.protein.type() != "number" || @.protein < 0 || @.protein > 10000 || !exists(@.carbs) || @.carbs.type() != "number" || @.carbs < 0 || @.carbs > 10000 || !exists(@.fat) || @.fat.type() != "number" || @.fat < 0 || @.fat > 10000)')
      end
    else items='[]'::jsonb and not photo_used end
  );
